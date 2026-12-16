<template>
  <!-- Desktop and tablet: the body of the right-hand dock (SideDock). Kept alive while another tab has the dock, so a half-written question survives a tab switch. -->
  <Teleport v-if="docked" to="#side-dock-body" defer>
    <div v-show="ui.open" class="flex min-h-0 flex-1 flex-col" aria-label="Familiar" data-testid="ask-panel">
      <AskSurface ref="surface" docked v-bind="surfaceProps" v-on="surfaceHandlers" />
    </div>
  </Teleport>

  <!-- Phones: a sheet above the bottom nav; while the on-screen keyboard is up, from the status bar to the keyboard, over the nav. -->
  <template v-if="isMobile">
    <!-- The sheet takes its place in the modal stack: above a modal it was opened from, below anything opened from inside it (a confirm, the paywalls, the report form). -->
    <div v-if="ui.open" class="fixed inset-0 bg-black/40" :style="{ zIndex: sheetZ ?? undefined }" @click="ui.closePanel()" />
    <div
      v-if="ui.open"
      :class="['fixed bottom-[calc(4rem+env(safe-area-inset-bottom)+var(--dock-bottom,0px))] inset-x-0 flex flex-col rounded-t-2xl border-t border-border bg-card', fullSheet ? 'top-[calc(env(safe-area-inset-top)+0.5rem)]' : 'h-[65vh]']"
      :style="[{ zIndex: sheetZ ?? undefined }, keyboard.sheetStyle.value]"
      role="dialog"
      aria-label="Familiar"
      data-testid="ask-panel"
    >
      <AskSurface ref="surface" v-bind="surfaceProps" v-on="surfaceHandlers" />
    </div>
  </template>

  <!-- A result that finished while the panel was closed, or the DM was somewhere else. -->
  <!-- The report form, with Ask's draft in it. Only its own Send files anything. -->
  <BugReportModal v-if="reportMounted" v-model="reportOpen" :draft="reportDraft ?? undefined" />

  <AskResultNotice v-if="notice" :notice="notice" @dismiss="notice = null" @open="openResult" />
</template>

<script setup lang="ts">
/**
 * Ask Grimoire's panel (#1253). Mounted by the layout the first time it is opened and left mounted, so a turn or a
 * generation running when it is hidden carries on and its result still arrives (as a notice and a dot on the
 * button). It owns the wiring; `AskSurface` is the face and `useAskConversation` the conversation.
 */
import { computed, defineAsyncComponent, nextTick, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useIsMobile } from "@/composables/useBreakpoint";
import { useLazyMount } from "@/composables/useLazyMount";
import { useKeyboardSheet } from "@/composables/useKeyboardSheet";
import { useSideDockOpen } from "@/composables/layout/useSideDockOpen";
import { FREE_ASKS_PER_DAY, type AskReportDraft } from "@edge-shared/agent/askContract";
import { useAskAdapters } from "@/ai/ask/useAskAdapters";
import { useAskConversation, type AskNotice } from "@/composables/ask/useAskConversation";
import type { RolledPress } from "@/composables/ask/askItems";
import { useRumourRoller } from "@/ai/ask/rollers/useRumourRoller";
import { useTrinketRoller } from "@/ai/ask/rollers/useTrinketRoller";
import type { RollOnlyGenerator, RollOnlyId } from "@/lib/ask/askRoll";
import { useEnableSource } from "@/composables/library/useEnabledSources";
import { stopVoiceLines } from "@/composables/voices/useVoiceLineSpeech";
import { primeAudioMeter } from "@/composables/voices/audioMeter";
import { loadLastAskConversation } from "@/composables/ask/askHistory";
import { useAuthStore } from "@/stores/auth";
import { useFamiliarVoice } from "@/composables/ask/useFamiliarVoice";
import { useTableVoiceRates } from "@/composables/voices/useTableVoice";
import { askContextFor } from "@/composables/ask/askContext";
import { useAskUsage } from "@/composables/ask/askUsage";
import { useOutOfCredits } from "@/composables/ai/useOutOfCredits";
import { useConfirm } from "@/composables/useConfirm";
import { useCampaignStore } from "@/stores/campaign";
import { useAskUiStore } from "@/stores/ui/ask";
import { useCanonUiStore } from "@/stores/ui/canon";
import { useModalStack } from "@/components/common/overlays/modalStack";
import AskSurface from "@/components/ask/AskSurface.vue";
import { INTERVIEW_TURN_MESSAGE } from "@edge-shared/agent/askContract";
import { stopChapterPath, type AskWalkView } from "@/lib/ask/askWalkCopy";
import { stopKey, type WalkStopRef } from "@/lib/canon/canonWalk";
import { useStatBlockBinder } from "@/composables/canon/useStatBlockBinding";
import { useCanAskInWords } from "@/composables/ask/useFamiliarAccess";
import { useAskPendingTable } from "@/composables/ask/useAskPendingTable";
import AskResultNotice from "@/components/ask/AskResultNotice.vue";

const ui = useAskUiStore();
const { confirm } = useConfirm();
const route = useRoute();
const router = useRouter();
const campaign = useCampaignStore();
const isMobile = useIsMobile();
const sheetZ = useModalStack(() => isMobile.value && ui.open);
const keyboard = useKeyboardSheet();
const dockOpen = useSideDockOpen();
const docked = computed(() => !isMobile.value && dockOpen.value);
const { openOutOfCredits } = useOutOfCredits();
const usage = useAskUsage();
const adapters = useAskAdapters();
const surface = ref<InstanceType<typeof AskSurface> | null>(null);
const notice = ref<AskNotice | null>(null);

const BugReportModal = defineAsyncComponent(() => import("@/components/common/overlays/BugReportModal.vue"));
const reportOpen = ref(false);
const reportMounted = useLazyMount(reportOpen);
const reportDraft = ref<AskReportDraft | null>(null);

const voice = useFamiliarVoice();
const auth = useAuthStore();
const rates = useTableVoiceRates();

const words = useCanAskInWords();
/** The DM asked for the shelf back over the conversation; any choice or new words returns to the thread. */
const shelfAsked = ref(false);

const enableSource = useEnableSource();

const convo = useAskConversation({
  // "Switch it on" on a rolled card whose book is not on for the campaign (Grimoire Tables): its roll runs again after.
  enableBook: async (book) => { await enableSource.mutateAsync({ source_slug: book.slug, source_title: book.title }); },
  canAskInWords: () => words.value,
  bind: useStatBlockBinder(),
  campaignId: () => campaign.activeCampaignId,
  context: () => askContextFor({ path: route.path, query: route.query }, route.meta.title),
  adapters,
  campaignName: () => campaign.activeCampaign?.name ?? "this campaign",
  routePath: () => route.fullPath,
  // The last conversation comes back after a reload: the server keeps it, so the panel should too.
  restore: async (campaignId) => {
    const userId = auth.user?.id;
    return userId === undefined ? null : loadLastAskConversation(userId, campaignId);
  },
  // Ooru reads its own words only: the conversation hands over the replies, nothing else. Only while its switch is
  // on screen: a voice the DM cannot see cannot be turned off, so it must not speak (or charge).
  onReplied: ({ sessionId, texts }) => {
    const campaignId = campaign.activeCampaignId;
    if (campaignId !== null && voicePerMinute.value !== null) voice.say({ campaignId, sessionId, texts });
  },
  onFinished: ({ startedAt, ...finished }) => {
    // Generation goes on with the panel shut. The DM is told by the dot, and by a slip if they are not looking at
    // the place it started from; when they are looking at the panel it is already in the thread.
    if (!ui.open) ui.markUnread();
    if (!ui.open || route.fullPath !== startedAt) notice.value = finished;
  },
});

useAskPendingTable({
  campaignId: () => campaign.activeCampaignId,
  taken: () => { shelfAsked.value = false; },
  names: (cultureId) => convo.addNames(cultureId),
  rolled: (table, roll) => convo.addTableRoll(table, roll),
  failed: (message) => convo.fail(message),
});

// A generator that is only rolled (Rumour, Trinket): its rolled card opens straight, free, with nothing to type. Built
// here, in setup, but they read nothing until a roll asks (the panel is mounted on every page).
const rollers: Record<RollOnlyId, RollOnlyGenerator> = { rumour: useRumourRoller(), trinket: useTrinketRoller() };
watch(
  () => ui.pendingRoller,
  (pending) => {
    const taken = pending ? ui.takePendingRoller() : null;
    if (taken === null) return;
    shelfAsked.value = false;
    void convo.rollOnly(rollers[taken]);
  },
  { immediate: true },
);

// The shelf's Weather row: today's sky as a card in the thread, read from the calendar when drawn.
watch(
  () => ui.pendingWeather,
  (pending) => {
    if (!pending || !ui.takePendingWeather()) return;
    shelfAsked.value = false;
    convo.addWeather();
  },
  { immediate: true },
);

// The shelf's Advise rows, and a page's Advise button: an advisor card in the thread, free, with nothing to type.
watch(
  () => ui.pendingAdvisor,
  (pending) => {
    const taken = pending ? ui.takePendingAdvisor() : null;
    if (taken === null) return;
    shelfAsked.value = false;
    convo.addAdvisor(taken.advisor, taken.target);
  },
  { immediate: true },
);

// The shelf's Names row asks for a Name card: it joins the thread, free, with nothing to type.
watch(
  () => ui.pendingNames,
  (pending) => {
    const taken = pending ? ui.takePendingNames() : null;
    if (taken === null) return;
    shelfAsked.value = false;
    convo.addNames(taken.cultureId ?? undefined);
  },
  { immediate: true },
);

/** On a phone a card a button opened, still to be filled in, takes the whole sheet: its form is long and its price stays in view. */
const fullSheet = computed(() => convo.items.value.some((i) => (i.kind === "proposal" && i.origin === "button" && i.state === "quote") || i.kind === "advisor"));

const freeLeft = computed(() => convo.freeLeft.value ?? usage.freeLeft.value);
// The count stays until it runs out: switching to the cost sentence after the first question read as if the free
// ones were already gone (maintainer, 23 Nov 2026).
const allowanceLine = computed(() => {
  if (freeLeft.value === null) return "";
  if (freeLeft.value === 0) return "No free questions left today. An answer now costs what it uses, charged in whole credits.";
  return `${freeLeft.value} of ${FREE_ASKS_PER_DAY} free questions left today`;
});

/**
 * Starts a fresh conversation unless that would lose something paid for: never while a generation is in flight (the
 * button is disabled, and a search or Suggest waits the same way), and only on a yes while one awaits Create. Starting
 * over silences the old answer. Resolves whether it started over.
 */
async function startOver(): Promise<boolean> {
  if (convo.generating.value) return false;
  const waiting = convo.holding.value;
  if (waiting !== null && !(await confirm(`Discard the ${waiting} you have not saved? What it cost is spent.`, { title: "Start over?", confirmLabel: "Discard it" }))) return false;
  voice.stop();
  stopVoiceLines();
  convo.newConversation();
  return true;
}

/** What Ooru's voice costs a minute, when the server speaks with ElevenLabs at all; null hides the switch. */
// Ooru's voice is paid, so it goes with words.
const voicePerMinute = computed(() => (words.value && rates.data.value?.on === true ? rates.data.value.perMinute.elevenlabs : null));
const voiceNote = computed(() => {
  if (!voice.on.value) return null;
  if (voice.broke.value) return "Ooru went quiet: you are out of credits.";
  if (voice.spent.value) return "Ooru went quiet: the voices allowance is used up for now.";
  if (voice.unavailable.value) return "Ooru cannot speak: voices are not switched on.";
  return null;
});

/** What "Design it with me" shows the pane; the engine itself stays in the conversation. */
const walkView = computed<AskWalkView>(() => ({
  active: convo.walk.active.value,
  progress: convo.walk.progress.value,
  pitchWritten: convo.walk.progress.value.some((s) => s.step === "pitch" && s.state === "filled"),
  speciesKept: convo.walk.progress.value.some((s) => s.step === "species" && s.state === "filled"),
  awaiting: convo.walk.awaiting.value,
  drafted: convo.walk.draftedBlock.value !== null,
  spent: convo.walk.spent.value,
}));

// The page follows the walk: as the Familiar asks about a section, the Canon opens its chapter and brings it into view.
// Only on the Canon itself: a DM who has gone to another page is not pulled back by the next question.
const canonUi = useCanonUiStore();
let asked = 0;
watch(
  () => (convo.walk.current.value === null ? null : stopKey(convo.walk.current.value)),
  () => {
    const stop = convo.walk.current.value;
    if (stop === null || route.name !== "canon") return;
    canonUi.walkFocus = { step: stop.step, asked: ++asked };
    void router.replace(stopChapterPath(stop));
  },
);

const surfaceProps = computed(() => ({
  words: words.value,
  shelf: shelfAsked.value,
  items: convo.items.value,
  walk: walkView.value,
  interview: { active: convo.interview.active.value, told: convo.interview.told.value && !convo.running.value },
  adapters,
  running: convo.running.value,
  startingOverBlocked: convo.generating.value,
  // The owl moves while the words arrive and while Ooru reads them aloud: either is Ooru talking. Following the audio
  // alone left it still through the streaming, and for good on a reply the server declined to voice.
  speaking: convo.speaking.value || voice.speaking.value,
  // While Ooru's voice plays and the browser lets it be measured, the beak follows the sound itself.
  beakLevel: voice.speaking.value && voice.metered.value ? voice.level.value : null,
  campaignName: campaign.activeCampaign?.name ?? "No campaign",
  pageTitle: (route.meta.title as string | undefined) ?? null,
  allowanceLine: allowanceLine.value,
  voice: { shown: voicePerMinute.value !== null, on: voice.on.value, perMinute: voicePerMinute.value, note: voiceNote.value, playingText: voice.replaying.value },
}));

const surfaceHandlers = {
  new: () => {
    void startOver().then((started) => {
      if (started) shelfAsked.value = false;
    });
  },
  shelf: (shown: boolean) => { shelfAsked.value = shown; },
  rolled: convo.rollAgain,
  "names-again": convo.rerollNames,
  voice: (on: boolean) => voice.setOn(on),
  // Read a reply again: the server answers from the clip it kept, so one already read costs nothing.
  replay: (text: string) => {
    const campaignId = campaign.activeCampaignId;
    const sessionId = convo.sessionId();
    if (voice.replaying.value === text) return voice.stop();
    if (campaignId !== null && sessionId !== null && voicePerMinute.value !== null) voice.replay({ campaignId, sessionId, text });
  },
  close: () => ui.closePanel(),
  // Sending is a press, so the audio context can start: Ooru's reply that follows may then be metered.
  send: (text: string) => {
    shelfAsked.value = false;
    primeAudioMeter();
    // A send dropped at the AI-use notice puts the words back in the box rather than losing them.
    void convo.send(text).then((sent) => {
      if (!sent) ui.prefill = text;
    });
  },
  choose: convo.choose,
  "hand-off": convo.handOff,
  confirm: (id: number) => void convo.confirm(id),
  cancel: convo.cancel,
  adjust: convo.adjust,
  concept: convo.setConcept,
  roll: (id: number) => void convo.roll(id),
  "write-with-ai": (id: number) => void convo.writeWithAi(id),
  "roll-press": (id: number, press: RolledPress) => void convo.pressRoll(id, press),
  create: (id: number) => void convo.createPreview(id),
  again: (id: number) => void convo.againPreview(id),
  act: (id: number, section: number, row: number) => void convo.actOnRow(id, section, row),
  discard: convo.discardPreview,
  pick: convo.choosePreview,
  decide: convo.decide,
  retry: (id: number, i: number) => void convo.retryPart(id, i),
  leave: convo.leavePart,
  "walk-way": (id: number, way: "sections" | "story") => convo.chooseWay(id, way),
  "interview-leave": () => convo.interview.leave(),
  // One more turn: the Familiar writes up what was told, and its card opens the import with it.
  "interview-turn": () => void convo.send(INTERVIEW_TURN_MESSAGE),
  "walk-jump": (stop: WalkStopRef) => convo.walk.jump(stop),
  "walk-leave": () => convo.walk.leave(),
  "walk-decide": () => convo.walk.youDecide(),
  "walk-ideas": () => convo.walk.justIdeas(),
  "walk-skip": (stop: WalkStopRef) => void convo.walk.skip(stop),
  "walk-write": (id: number, text: string) => void convo.walk.writeMyself(id, text),
  "walk-enhance": (id: number, text: string) => void convo.walk.enhance(id, text),
  "walk-again": (id: number) => void convo.walk.again(id),
  "walk-next": (id: number) => void convo.walk.done(id),
  credits: (needed: number) => openOutOfCredits(needed),
  upgrade: () => void router.push("/billing"),
  review: (report: AskReportDraft) => {
    reportDraft.value = report;
    reportOpen.value = true;
  },
};

async function openResult(to: string) {
  const open = notice.value?.open;
  notice.value = null;
  await router.push(to);
  // Suggestions live in the page's own panel: it opens once the page is there.
  open?.();
}

// A question carried over from the search box starts a fresh conversation: it is a new question, not a reply.
watch(
  () => ui.pendingQuery,
  (pending) => {
    if (pending === null) return;
    const text = ui.takePendingQuery();
    // Without words it is dropped before anything is started over: the thread on screen stays.
    if (text === null || !words.value) return;
    shelfAsked.value = false;
    // When a generation is in flight or awaiting a yes, the question joins the thread it is in.
    void startOver().then(() => convo.send(text));
  },
  { immediate: true },
);

// A page's Generate button leaves a generator's card to open. It joins the thread (the DM may be mid-conversation)
// and sends nothing: no model is asked and nothing is charged until the card's gilt button is pressed.
watch(
  () => ui.pendingGenerator,
  (pending) => {
    if (pending === null) return;
    const taken = ui.takePendingGenerator();
    if (taken === null) return;
    shelfAsked.value = false;
    convo.openGenerator(taken);
  },
  { immediate: true },
);

// "Design it with me" asked for from the Canon: the Familiar asks how (the walk or the interview), nothing is charged.
watch(() => ui.pendingWalk, (pending) => {
  if (!pending || !ui.takePendingWalk()) return;
  shelfAsked.value = false;
  convo.offerWays();
}, { immediate: true });

// A request written into the box unsent (the Canon's Suggest) also starts a fresh conversation; the composer takes the text.
watch(
  () => ui.prefill,
  (text) => {
    if (text === null) return;
    // With no box to write it into, it is dropped, so it cannot turn up in the box of another campaign later.
    if (!words.value) return void ui.takePrefill();
    shelfAsked.value = false;
    void startOver();
  },
  { immediate: true },
);

// The hotkey and the button both ask for the input; the surface is only there once the panel is open. A panel first
// mounted for a table roll was never asked. Without words the shelf's table search answers instead.
watch(
  () => ui.focusRequest,
  async (request) => {
    if (request === 0) return;
    await nextTick();
    surface.value?.focus();
  },
  { immediate: true },
);

// Each question of Design it with me is answered by typing: the box takes the focus as it is asked, or the DM's first
// words land on the page's own shortcuts (a run on 26 Nov 2026 opened the sound deck that way).
watch(
  () => convo.walk.awaitingId.value,
  (id) => {
    if (id !== null) ui.focusRequest += 1;
  },
);

// A conversation belongs to one campaign: the old one's answer must not carry on speaking in the new.
watch(() => campaign.activeCampaignId, () => {
  shelfAsked.value = false;
  voice.stop();
  stopVoiceLines();
});

// A new turn silences the old answer, however it was started (typed, a chip chosen, a question carried over from
// search): in one place, so no path into a turn can forget it. The day's free questions are read again after each
// turn, so the line is the server's and not a guess.
watch(convo.running, (isRunning) => {
  if (isRunning) {
    voice.stop();
    stopVoiceLines();
  }
  else usage.refetch();
});

// The switch went away (voices off, or their price unknown): whatever was playing stops with it.
watch(voicePerMinute, (perMinute) => {
  if (perMinute === null) voice.stop();
});

// Opening the panel is seeing the result in the thread: the slip has done its job.
watch(
  () => ui.open,
  (open) => {
    if (open) notice.value = null;
  },
);

</script>
