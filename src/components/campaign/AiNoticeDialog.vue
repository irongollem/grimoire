<template>
  <AppModal :open="open" size="md" @close="dismiss">
    <ModalHeader
      :title="copy.title"
      :icon="IconInfo"
      tone="primary"
      closeable
      @close="dismiss"
    />

    <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-3 pb-4 flex flex-col gap-3">
      <p class="text-body text-foreground">{{ copy.intro }}</p>
      <template v-if="mode === 'choose'">
        <StopSlider v-model="level" :stops="AI_LEVEL_STOPS" label="AI in this campaign" :disabled="isSaving" />
        <p class="text-body text-foreground">{{ aiLevelDescription(level) }}</p>
        <p v-if="level === 'none'" class="text-caption text-muted-foreground">{{ AI_NONE_PICTURES }}</p>
      </template>
      <!-- The bullets are about what AI makes and receives, so they go with Everything. -->
      <ul v-if="mode !== 'choose' || level === 'everything'" class="flex flex-col gap-2">
        <li
          v-for="bullet in copy.bullets"
          :key="bullet"
          class="flex items-start gap-2 text-body text-muted-foreground"
        >
          <span class="mt-2 h-1.5 w-1.5 rounded-full bg-muted-foreground shrink-0" />
          <span>{{ bullet }}</span>
        </li>
      </ul>
      <RouterLink
        v-if="kind === 'ai_use' && mode !== 'choose'"
        :to="{ name: 'campaign-settings', query: { tab: 'ai' } }"
        class="inline-flex items-center gap-1 text-caption text-primary hover:underline self-start"
        @click="cancel"
      >
        Review this campaign's AI settings
        <IconExternalLink class="h-3 w-3" />
      </RouterLink>
      <!-- Hide AI art (#1178) where AI is first raised: a viewer who does not want to look at AI pictures says so
           here, whichever stop they pick for the campaign. -->
      <HideAiArtRow v-if="mode === 'choose'" class="mt-1 border-t border-border pt-3" />
      <p
        v-if="saveError"
        role="alert"
        class="text-caption text-destructive"
      >
        {{ saveError }}
      </p>
    </div>

    <div class="shrink-0 flex justify-end gap-2 px-5 pb-5 pt-2">
      <AppButton v-if="mode !== 'choose'" variant="subtle" size="sm" :label="cancelLabel" @click="cancel" />
      <AppButton
        variant="primary"
        size="sm"
        :disabled="isSaving"
        :label="confirmLabel"
        :autofocus="mode === 'choose' || undefined"
        @click="confirm"
      />
    </div>
  </AppModal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { IconInfo, IconExternalLink } from "@/lib/icons";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import ModalHeader from "@/components/common/overlays/ModalHeader.vue";
import HideAiArtRow from "@/components/campaign/HideAiArtRow.vue";
import StopSlider from "@/components/common/controls/StopSlider.vue";
import { AI_LEVEL_STOPS, AI_NONE_PICTURES, aiLevelDescription } from "@/data/aiLevels";
import type { AiLevel } from "@edge-shared/aiLevels.ts";
import { useAiAcknowledgements, type AiAcknowledgementKind } from "@/composables/ai/useAiAcknowledgements";
import { AI_USE_NOTICE_VERSION, AI_LIKENESS_NOTICE_VERSION, AI_PRO_REOFFER_NOTICE_VERSION } from "@/lib/legal";

/**
 * Reusable EU AI Act Art 50(1) consent dialog for both acknowledgement kinds.
 * See context/compliance/provenance-architecture.md §3. Recording happens
 * here (not in callers) so every gate that opens this dialog gets identical
 * "confirm records, cancel doesn't" behaviour for free.
 *
 * `mode: 'choose'` swaps the plain "AI is about to turn on" notice for the three-stop chooser (#1449), used by
 * `AiUseNoticeGate` when a campaign's `ai_level` has never been chosen (kind 'ai_use') and for the one-time
 * free->Pro re-ask on a smart-search campaign (kind 'ai_pro_reoffer', `proReoffer: true`; context/compliance/ai-act.md
 * §4). `confirm` carries the chosen stop. The acknowledgement is recorded here: 'ai_use' only when the stop is
 * Everything (it is the notice about generated content), the re-ask's whatever the stop. Writing `ai_level`, and any
 * second acknowledgement, is the caller's job (AiUseNoticeGate.vue).
 */
const { kind, mode = "notice", proReoffer = false, reask = false } = defineProps<{
  kind: AiAcknowledgementKind;
  /**
   * "notice": AI is about to be switched on (AiTab's slider). "first-use": AI is already on and the
   * DM is about to make their first request (`useAiUseGate`, #1437 l5). "choose": the opt-in chooser.
   */
  mode?: "notice" | "first-use" | "choose";
  /** Swaps the chooser's lead line for the Pro re-offer copy. Copy only — behavior differences live in AiUseNoticeGate.vue. */
  proReoffer?: boolean;
  /** The second ask of a campaign switched off before there was a middle stop: its own lead. */
  reask?: boolean;
}>();

const open = defineModel<boolean>({ required: true });

const emit = defineEmits<{
  /** The stop that was agreed to: the chooser's slider, and Everything for the other two modes. */
  confirm: [level: AiLevel];
  cancel: [];
}>();

/**
 * The stop this owner is already on, when the chooser asks them again: both second asks (the once-more one and the
 * Pro re-offer) go to a campaign on smart search. Null on the first ask.
 */
const standingLevel = (): AiLevel | null => (reask || proReoffer ? "search" : null);
/** The chooser's stop each time it opens: where the owner stands, or Everything when they have never chosen. */
const startingLevel = (): AiLevel => standingLevel() ?? "everything";
const level = ref<AiLevel>(startingLevel());
watch(open, (isOpen) => {
  if (isOpen) level.value = startingLevel();
});

const { acknowledge } = useAiAcknowledgements();
const isSaving = ref(false);
const saveError = ref("");
let saveAttempt = 0;

const version = computed(() => {
  if (kind === "ai_use") return AI_USE_NOTICE_VERSION;
  if (kind === "likeness") return AI_LIKENESS_NOTICE_VERSION;
  return AI_PRO_REOFFER_NOTICE_VERSION;
});

const BASE_COPY: Record<"ai_use" | "likeness", { title: string; intro: string; bullets: string[] }> = {
  ai_use: {
    title: "Before you turn on AI",
    intro: "This campaign is about to start using AI-generated content. A few things worth knowing:",
    bullets: [
      "Drafts can be inaccurate, generic, or resemble existing published works. Always review before using them.",
      "Your prompts and relevant campaign context are sent to a third-party AI provider (OpenAI, Anthropic, or Google, whichever Grimoire uses for that generation).",
      "Generated content carries an invisible AI marker, as required by EU law.",
    ],
  },
  likeness: {
    title: "Before you use a portrait",
    intro: "This feature sends a portrait image to the AI provider, and for minis, to Meshy as well, to guide the generated artwork.",
    bullets: [
      "Only use images you have the right to use. A real person's likeness needs their permission.",
      "Minis inherit the portrait's visibility setting and can end up public.",
    ],
  },
};

// The same three facts as the toggle's notice, said to a DM whose campaign already uses AI: the
// toggle's "is about to start using AI" was wrong there (#1437 l5). Asked right before their first
// request, so the button carries on with it.
const FIRST_USE_COPY = {
  title: "This campaign uses AI",
  intro: "AI is switched on for this campaign. Before your first request, a few things worth knowing:",
  bullets: BASE_COPY.ai_use.bullets,
};

// The chooser (frame 11 of design 11, #1449), shown at first campaign open. Deliberately not folded into
// BASE_COPY['ai_use']: the plain notice is shown mid-choice and reads differently on purpose.
const CHOOSE_COPY = {
  title: "Bring AI to this campaign?",
  intro: "Grimoire works without AI. Choose how much of it you want here; you can change it any time in Settings.",
  bullets: [
    "Drafts can be inaccurate or resemble existing works. Review before using.",
    "Prompts and relevant campaign context are processed by the third-party AI provider this campaign uses (OpenAI, Anthropic, or Google).",
    "Generated content carries an invisible AI marker, as EU law requires.",
  ],
};

// The free->Pro re-ask (context/compliance/ai-act.md §4, 4 Aug 2026) reuses the chooser; only the lead changes, to
// say what this campaign has now instead of pitching as if nothing happened.
const PRO_REOFFER_LEAD = {
  title: "Your Pro plan includes monthly AI credits",
  intro:
    "This campaign has smart search only. Pro includes a batch of AI credits every month (for NPCs, encounters, recaps, artwork and more, grounded in your own campaign), so here's a fresh choice.",
};

const REASK_LEAD = {
  title: CHOOSE_COPY.title,
  intro:
    "You chose to keep AI off. Grimoire now has a middle way: Smart search without anything written for you. Choose how much AI you want here; you can change it any time in Settings.",
};

// Full per-kind copy table, including a defensive 'ai_pro_reoffer' entry —
// in practice this kind is only ever paired with mode="choose" (handled
// below), so this entry is a fallback, not the primary path.
const COPY: Record<AiAcknowledgementKind, { title: string; intro: string; bullets: string[] }> = {
  ...BASE_COPY,
  ai_pro_reoffer: { ...CHOOSE_COPY, ...PRO_REOFFER_LEAD },
};

const copy = computed(() => {
  if (mode === "first-use") return FIRST_USE_COPY;
  if (mode !== "choose") return COPY[kind];
  if (reask) return { ...CHOOSE_COPY, ...REASK_LEAD };
  return proReoffer ? { ...CHOOSE_COPY, ...PRO_REOFFER_LEAD } : CHOOSE_COPY;
});

const confirmLabel = computed(() => {
  if (mode === "first-use") return isSaving.value ? "Saving…" : "Continue";
  if (mode !== "choose") return isSaving.value ? "Saving…" : "I understand";
  return isSaving.value ? "Saving…" : "Use this";
});
const cancelLabel = computed(() => (mode === "first-use" ? "Not now" : "Cancel"));

/**
 * Closing the dialog without a button: the cross, Escape or the backdrop. On the first ask that keeps the stop shown,
 * Everything unless the slider was moved (AI is the default, 23 Nov 2026): the choice only decides what is offered,
 * nothing is generated until the DM asks. On a second ask closing keeps the campaign's own stop, wherever the slider
 * is: a close never turns generation on for someone who had not chosen it. After a failed save a close really closes,
 * so a broken connection cannot hold the screen. Every other notice closes as a cancel.
 */
function dismiss() {
  if (mode === "choose" && !saveError.value) {
    level.value = standingLevel() ?? level.value;
    void confirm();
  } else cancel();
}

async function confirm() {
  const attempt = ++saveAttempt;
  const agreed: AiLevel = mode === "choose" ? level.value : "everything";
  saveError.value = "";
  isSaving.value = true;
  try {
    if (agreed === "everything" || kind === "ai_pro_reoffer") await acknowledge(kind, version.value);
    // The user may close the dialog while a slow request is in flight. Do not
    // apply the confirmed action after they have cancelled it.
    if (attempt !== saveAttempt || !open.value) return;
    open.value = false;
    emit("confirm", agreed);
  } catch {
    if (attempt === saveAttempt && open.value) {
      saveError.value = mode === "choose"
        ? "We couldn't save this choice. Check your connection, then try again or close this and choose later in Settings."
        : "We couldn't save this acknowledgement. Check your connection, then try again or close this notice.";
    }
  } finally {
    if (attempt === saveAttempt) isSaving.value = false;
  }
}

function cancel() {
  saveAttempt += 1;
  isSaving.value = false;
  saveError.value = "";
  open.value = false;
  emit("cancel");
}
</script>
