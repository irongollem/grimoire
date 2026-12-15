<template>
  <div class="runner-root">
    <RunnerUnsavedNotice :unsent="store.unsentBatches" :failures="store.sendFailures" />
    <!-- Before round 1 there is nothing to run: the runner only asks how to start (#1437). -->
    <RunnerNotStarted
      v-if="!store.started && store.encounterId === mountedFor"
      :encounter-id="encounterId"
      :encounter-name="store.encounterName"
      :ready="readyToStart"
      :send="sendStart"
    />

    <!-- A fight that is over has left the store: nothing is drawn while the page leaves. One screen for every
         started fight, with or without a map and at every width (#1437): the layout decides what the width allows. -->
    <PlayLayout
      v-else-if="store.started"
      class="flex-1"
      v-model:selected-id="selectedId"
      v-model:selected-trap-id="selectedTrapId"
      v-model:tools-open="toolsOpen"
      :pinned="pinned"
      :shown-id="shownId"
      :status="status"
      :return-to="returnTo"
      :has-map="canOpenBattleMap"
      :battle-map-reason="battleMapDisabledReason"
      :location-id="encounter?.location_id ?? null"
      :encounter-id="encounterId"
      :heroes="heroes"
      :test-run="testRun"
      :can-generate="campaign.isAiEnabled"
      :turn-timer-seconds="turnTimerSeconds"
      :turn-reset-key="turnResetKey"
      :party-members="partyMembers ?? []"
      @toggle-pin="togglePin"
      @back-to-turn="showTurn"
      @table-screen="openTableScreen"
      @generate="openGenerator"
      @abandon="handleAbandon"
      @end-fight="handleEndCombat"
      @reroll-initiative="handleRerollInitiative"
    />

    <ComplicationGeneratorDialog v-if="campaign.isAiEnabled" v-model="generatorOpen" :mode="generatorMode" :steer-seed="generatorSeed" />
  </div>
</template>

<script setup lang="ts">
import { useConfirm } from "@/composables/useConfirm";
import { useHotkeys } from "@/composables/useHotkeys";
import { useEncounterSite } from "@/composables/locations/useEncounterSite";
import { afterFightRoute } from "@/lib/locations/explore";
const { confirm } = useConfirm();
import { ref, computed, watch, onUnmounted, provide } from "vue";
import { useRouter, useRoute } from "vue-router";
import { useMadeUpDraftStore } from "@/stores/ui/madeUpDraft";
import { useRunnerPanelFollow } from "@/composables/encounters/useRunnerPanelFollow";
import { rerollInitiativeConfirm } from "@/lib/encounters/rerollInitiativeConfirm";
import { failureLine } from "@/lib/encounters/fightWire";
import { useEncounter } from "@/composables/encounters/useEncounters";
import { useCombatExploration } from "@/composables/encounters/useCombatExploration";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useUpdateNpc } from "@/composables/npcs/useNpcs";
import { buildNpcSyncUpdate } from "@/lib/encounters/npcEncounterSync";
import { useEncounterLive } from "@/composables/encounters/useEncounterLive";
import { useTestRun } from "@/composables/encounters/useTestRun";
import { useFightCommands } from "@/composables/encounters/useFightCommands";
import type { FightLifecycleCommand } from "@/lib/encounters/fightWire";
import { RUNNER_STAND_INS, RUNNER_TAKE_TURN, autopilotDownTakesTurn, autopilotStopsAt, createRunnerTakeTurn } from "@/components/encounters/runnerResolve";
import { standInIdsOf } from "@/lib/encounters/standIns";
import { useCreatureTurns } from "@/composables/encounters/useCreatureTurns";
import { provideTurnPlayback } from "@/composables/encounters/useTurnPlayback";
import { useRunnerAutopilot } from "@/composables/encounters/useRunnerAutopilot";
import { useToast } from "@/composables/useToast";
import { useCampaignStore } from "@/stores/campaign";
import { usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import { initiativePromptArgs } from "@/composables/encounters/initiativePrompt";
import { useCombatantExtras } from "@/composables/encounters/useCombatantExtras";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import { useOptionalRules, isRuleEffectivelyEnabled } from "@/composables/rules/useOptionalRules";
import { tableRulesOf } from "@/systems/dnd5e/optionalRules/tableRules";
import { useTurnTimerConfig } from "@/composables/encounters/useTurnTimerConfig";
import { requestAudioTheme, releaseAudioTheme } from "@/lib/audio/audioTriggers";
import { useEvergreenWildShape } from "@/composables/encounters/useEvergreenWildShape";
import RunnerUnsavedNotice from "./RunnerUnsavedNotice.vue";
import ComplicationGeneratorDialog from "./ComplicationGeneratorDialog.vue";
import { useAskPrefill } from "@/ai/ask/screens/useAskPrefill";
import type { ComplicationMode } from "@/ai/useComplicationGeneration";
import PlayLayout from "./play/PlayLayout.vue";
import RunnerNotStarted from "./RunnerNotStarted.vue";

const store = useEncounterRunStore();
const router = useRouter();
const route = useRoute();
// The fight this runner was mounted for. The surface unmounts the runner when the route's id changes, and by then
// `route.params.id` already names the next fight, so anything sent while leaving must not read it.
const mountedFor = route.params.id as string;
const encounterId = computed(() => mountedFor);
const fightSite = useEncounterSite(encounterId);
const campaign = useCampaignStore();
const toast = useToast();
const { liveState, liveStateLoaded } = useEncounterLive(encounterId.value);
// The loaded flag and the row are shared by every screen, so right after switching fights they can still describe
// the last one, so a start waits for this.
const liveRowRead = computed(
  () => liveStateLoaded.value && (liveState.value === null || liveState.value.encounter_id === mountedFor),
);
// A rehearsal: started without a session, so the players are not shown it and it leaves no trace.
const run = useTestRun();
const testRun = computed(() => run.active());

// Every change to the fight goes to the server as a command (`store.dispatch`, queued behind what the screen
// shows at once); this keeps them moving and brings the server's answers back. It also sends the lifecycle
// commands below: starting, ending and abandoning. A fight the server will not take
// commands for any more (ended on another device, gone) leaves the runner.
const fight = useFightCommands(encounterId, {
  onLost: () => {
    releaseEncounterAudio();
    void router.push(`/encounters/${encounterId.value}`).then(() => fight.releaseFight());
  },
});

// Every panel that lists a creature's actions offers "Run this turn for me" through this (Runner, Play, phone). A
// failure shows on that creature's panel with no retry: asking again is a new request, which could play the turn twice.
// What the server played is shown at a pace the table can follow (the slide, then the dice, then the damage): the map and
// the card read this playback, and the turn waits for it before the autopilot passes on.
const playback = provideTurnPlayback();
const runnerTakeTurn = createRunnerTakeTurn(
  fight.takeTurn,
  (error) => failureLine("Couldn't run that turn.", error),
  (run, before) => playback.play(run, before),
);
provide(RUNNER_TAKE_TURN, runnerTakeTurn);

// Autopilot (#1203, carried into #1021 row 5a): a standing switch that has the server play every creature's turn
// and pass it on, the way the solo table does, so the Dungeon Master only steps in for the players. It stops at a
// player's turn (not a stand-in's, which the AI plays), at anyone the rules cannot play, when a turn could not be run (the reason is on that creature's
// panel), and when a creature walked out of a player's reach: that opportunity attack is the table's to settle
// before the turn moves on. Kept on this device.
const autopilot = useRunnerAutopilot();
// The characters whose player let the AI play them and whose DM switched it on (#1021 row 26): autopilot plays their turns, down or up.
const { data: partyMembers } = useActiveParty();
const standIns = computed(() => standInIdsOf(partyMembers.value ?? []));
provide(RUNNER_STAND_INS, standIns);
useCreatureTurns({
  enabled: () => autopilot.value,
  stopsAt: (now) => autopilotStopsAt(standIns.value)(now),
  downTakesTurn: (now) => autopilotDownTakesTurn(standIns.value)(now),
  started: () => store.started,
  active: () => store.activeCombatant,
  turnKey: () => `${store.round}:${store.activeCombatant?.instance_id}`,
  run: async (instanceId) => {
    await runnerTakeTurn.run(instanceId);
    if (runnerTakeTurn.errors[instanceId] !== undefined) return false;
    const result = runnerTakeTurn.results[instanceId];
    return result === undefined || result.provokedPlayer.length === 0;
  },
  next: () => store.nextTurn(),
  // The playback has already taken its time; this is only the beat before the turn passes.
  pauseMs: 1200,
});
// Passing the turn by hand (or any way but the autopilot's own, whose playback has finished) shows everything at once,
// and so does turning the autopilot off mid-play.
watch(
  () => `${store.round}:${store.activeCombatant?.instance_id}`,
  () => playback.skip(),
);
watch(autopilot, (on) => {
  if (!on) playback.skip();
});

const { data: encounter } = useEncounter(encounterId);
// Shared with the Play map (via useEncounterRoom internally): the two must never disagree
// about which map an encounter opens on, which cells are its focus room, or when it is legal.
const { canOpenBattleMap, battleMapDisabledReason, mapPlaceId } = useCombatExploration(encounterId);

/** The table screen is the map's own, a second window for the TV; it follows this fight while it is live (#1133). */
function openTableScreen() {
  if (mapPlaceId.value === null) return;
  window.open(`/locations/${mapPlaceId.value}/table`, "_blank", "noopener,noreferrer");
}
const { mutateAsync: updateNpc } = useUpdateNpc();

// What the card shows (#1437 t4): whoever's turn it is, unless the DM picks or pins someone. The same at every width.
const activeId = () => store.activeCombatant?.instance_id ?? null;
const { selectedId, shownId, pinned, status, togglePin, backToTurn } = useRunnerPanelFollow({
  activeId,
  presentIds: () => store.combatants.map((c) => c.instance_id),
  follow: () => true,
});
const selectedTrapId = ref<string | null>(null);
// A trap on show is a passing pick too: the next turn takes the card back.
watch(activeId, () => {
  selectedTrapId.value = null;
});
const returnTo = computed(() => {
  if (status.value !== "picked" && status.value !== "pinned") return null;
  return shownId.value === activeId() ? null : (store.activeCombatant?.name ?? null);
});

function showTurn() {
  selectedTrapId.value = null;
  backToTurn();
}

function closeDetail() {
  if (selectedTrapId.value !== null) selectedTrapId.value = null;
  else selectedId.value = null;
}
// Escape puts a picked combatant or trap away; it is live only while one is picked. It comes after the deck, the Tools
// sheet and the map's tool (each binds its own Escape while it is open), so one press closes one thing.
useHotkeys(
  [{ combo: "escape", description: "Close the combatant on show", hidden: true, dismiss: true, handler: closeDetail }],
  { layer: "overlay", enabled: () => selectedId.value !== null || selectedTrapId.value !== null },
);
const toolsOpen = ref(false);

// The AI complication / reinforcement generator, opened from the header's More
// menu. Hidden, not disabled, when the campaign's AI is off.
const generatorOpen = ref(false);
const generatorMode = ref<ComplicationMode>("complication");

function openGenerator(mode: ComplicationMode) {
  generatorMode.value = mode;
  generatorOpen.value = true;
}

// Ask Grimoire (#1253) opens the complication dialog with the DM's wording as the steer; the DM presses Generate.
const generatorSeed = ref<{ text: string } | null>(null);
useAskPrefill("complication", (text, inputs) => {
  generatorSeed.value = { text };
  openGenerator(inputs.mode === "reinforcements" ? "reinforcements" : "complication");
});

// The spawn panel's "Ask the Familiar for a match" (#1437): the Reinforcements card, with the name and CR filled in.
const madeUp = useMadeUpDraftStore();
watch(
  () => madeUp.request,
  (request) => {
    if (!request) return;
    generatorSeed.value = { text: `${request.name}, CR ${request.cr}` };
    openGenerator("reinforcements");
  },
);

/** The fight's heroes, for the headers' "who is here". */
const heroes = computed(() =>
  store.combatants.flatMap((c) =>
    c.type === "player" && c.party_member_id
      ? [{ partyMemberId: c.party_member_id, name: c.name, portraitUrl: c.portrait_url ?? null, portraitFocalPoint: c.portrait_focal_point ?? null }]
      : [],
  ),
);

// ── Initiative rolling ───────────────────────────────────────────────────────
// The store owns the "who still needs a value" logic; the actual d20 goes
// through promptRoll so the DM's physical-dice preference is honoured — one
// manual-entry prompt per combatant, in initiative-list order. Rolls are silent:
// the initiative order is broadcast through the live encounter state anyway, and
// posting each monster's roll to campaign chat would leak the hidden ones.
// `store.rollingInitiative` is the shared busy flag — the top bar and every
// per-combatant roll button disable together, since the manual-entry prompt is a
// single global slot.
const { promptRoll } = usePromptedRoll();

// The table's edition decides which condition rules (Exhaustion, check
// disadvantage) an initiative roll follows; the store's re-roll reads it too.
const { ruleset } = useTableRuleset();
watch(ruleset, (r) => store.setRuleset(r), { immediate: true });

const { extrasFor } = useCombatantExtras(() => partyMembers.value);
store.setInitiativeRoller(async (combatant) => {
  const result = await promptRoll({
    counts: { 20: 1 },
    ...initiativePromptArgs(combatant, ruleset.value, await extrasFor(combatant)),
    label: `Initiative · ${combatant.name}`,
    senderName: combatant.name,
    silent: true,
  });
  return result?.total ?? null;
});

// ── Optional combat rules (turn timer + random initiative) ───────────────────
const { data: campaignRules } = useOptionalRules();

// Re-roll initiative each round when the DM has enabled the rule. Kept in sync
// so toggling it mid-fight takes effect on the next round wrap.
watch(
  () => isRuleEffectivelyEnabled(campaignRules.value, "random_initiative"),
  (on) => store.setRandomizeInitiativeEachRound(on),
  { immediate: true },
);

// The rules a fight reads (massive damage, morale, lingering injuries) are laid under it like the flag above.
watch(
  () => tableRulesOf(campaignRules.value ?? []),
  (rules) => store.setTableRules(rules),
  { immediate: true, deep: true },
);

// Turn timer — restarts whenever the active combatant or round changes.
const { turnTimerSeconds, turnResetKey } = useTurnTimerConfig(
  computed(() => store.round),
  computed(() => store.activeCombatant?.instance_id),
);

// ── Themed audio ─────────────────────────────────────────────────────────────
//
// Fired on Start fight, test run or not: the music should come up when the
// fight starts, whether or not anyone is watching remotely.
//
// This asks; it does not command. If nothing is tagged with the encounter's
// theme the soundboard leaves the room exactly as it found it.
const audioSourceId = computed(() => `encounter:${encounterId.value}`);

function requestEncounterAudio() {
  const current = encounter.value;
  if (!current) return;
  const theme = current.audio_theme;
  if (theme === null || theme.trim() === "") return;
  requestAudioTheme({
    sourceId: audioSourceId.value,
    theme,
    slot: "music",
    label: current.name,
    kind: "encounter",
  });
}

function releaseEncounterAudio() {
  releaseAudioTheme(audioSourceId.value);
}

const readyToStart = computed(() => liveRowRead.value && partyMembers.value !== undefined);

/** The `start` command, and the music once the fight has begun. */
async function sendStart(command: Extract<FightLifecycleCommand, { type: "start" }>) {
  await fight.lifecycle(command);
  if (store.encounterId === mountedFor) requestEncounterAudio();
}

// A fight already under way is not started again, so an intent that reaches one is only dropped.
if (store.started && route.query.start !== undefined) {
  const rest = { ...route.query };
  delete rest.start;
  delete rest.test;
  delete rest.surprised;
  void router.replace({ query: rest });
}

// A toast outlives this screen, so its Try again does nothing once the runner is gone.
let unmounted = false;

/** A failed lifecycle command: what did not happen, why, and the same thing again. */
function reportWithRetry(what: string, error: unknown, again: () => void) {
  toast.error(failureLine(what, error), undefined, {
    action: {
      label: "Try again",
      run: () => {
        if (!unmounted) again();
      },
    },
  });
}

// The party's sheets reach the fight through the server (`sync_party`, see useFightCommands), and the
// character-row writes a fight makes are the server's too, so nothing here reads or writes a party row.
useEvergreenWildShape();

// ── Live roster-NPC sync ─────────────────────────────────────────────────────
// Roster NPCs run as combatants of type "monster" carrying an `npc_id`. Their
// records are written back the moment it matters — NOT at conclusion: a token the
// DM cycles to "revealed" (seen) joins the party's seen list, and a token that
// drops to 0 HP is marked dead — but a hidden death is recorded without being
// disclosed (reveal always requires being seen). Mirrors how monster discovery
// fires on reveal. Dedup is by the builder itself: it returns null when nothing
// would change, and we patch the local snapshot so re-fires stay no-ops.
watch(
  () => store.combatants
    .filter((c) => c.type === "monster" && c.npc_id)
    .map((c) => ({ npcId: c.npc_id!, seen: c.reveal_state === "revealed", died: c.hp <= 0 })),
  (rows) => {
    // A test run kills and reveals nobody.
    if (run.active()) return;
    const partyMemberIds = (partyMembers.value ?? []).map((m) => m.id);
    for (const row of rows) {
      if (!row.seen && !row.died) continue;
      const npc = store.availableNpcs.find((n) => n.id === row.npcId);
      if (!npc) continue;
      const update = buildNpcSyncUpdate(npc, partyMemberIds, { seen: row.seen, died: row.died });
      if (update) {
        Object.assign(npc, update); // keep the local snapshot fresh so re-fires stay no-ops
        void updateNpc({ id: row.npcId, update });
      }
    }
  },
);

onUnmounted(() => {
  unmounted = true;
  store.setInitiativeRoller(null);
  // Leaving the runner mid-fight still gives the slot back. Without this the
  // battle music would follow the DM around the app with nothing left on screen
  // to stop it.
  releaseEncounterAudio();
});

/** The server rolls for everyone (`reshuffle_initiative`): no dice prompts, and a typed number is replaced like any other. */
async function handleRerollInitiative() {
  const ask = rerollInitiativeConfirm();
  const sure = await confirm(ask.message, ask.options);
  if (sure) store.reshuffleInitiative();
}

async function handleAbandon() {
  if (!await confirm("Abandon this run? Party HP and conditions will NOT be updated.")) return;
  await abandonRun();
}

async function abandonRun() {
  try {
    // Hit points and conditions stay as they were; the server clears the rolls, which belonged to this fight.
    await fight.lifecycle({ type: "abandon" });
  } catch (error) {
    reportWithRetry("Couldn't abandon the fight.", error, () => void abandonRun());
    return;
  }
  releaseEncounterAudio();
  fight.releaseFight();
  router.push(`/encounters/${encounterId.value}`);
}

async function handleEndCombat() {
  const ask = run.active()
    ? "End this test run? Nothing from it is saved to the party."
    : "End combat? Party HP, conditions, and curses will be updated.";
  if (!await confirm(ask)) return;
  await endFight();
}

async function endFight() {
  try {
    // The server writes what the fight leaves on each character, companion and the party's standing, from the
    // sheets as the players last changed them and the tokens as they stand (#1133 decision 7).
    await fight.lifecycle({ type: "end_combat", siteId: fightSite.value?.id ?? null });
  } catch (error) {
    reportWithRetry("Couldn't end the fight.", error, () => void endFight());
    return;
  }
  // Hands the music slot back to whatever was playing before the fight, or
  // stops it if the DM had nothing running.
  releaseEncounterAudio();
  fight.releaseFight();
  // A fight anchored in a site goes back to exploring it; any other back to its encounter (#1125).
  router.push(afterFightRoute(encounterId.value, fightSite.value));
}
</script>

<style scoped>
@reference "@/assets/main.css";

.runner-root {
  @apply flex flex-col h-full min-h-0;
}
</style>
