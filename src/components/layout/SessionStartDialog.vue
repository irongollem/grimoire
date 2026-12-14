<template>
  <AppModal :open="open" size="sm" @close="emit('update:open', false)">
    <ModalHeader
      :title="continuing ? 'Continue the session' : 'Start the session'"
      subtitle="Reveals post to your players' chat while it runs."
      :icon="IconEncounter"
      tone="primary"
    />

    <form class="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4" @submit.prevent="onConfirm">
      <!-- #1058: an evening ended by accident or by a long break is reopened,
           not started again as a second session with the next number. -->
      <SegmentedControl
        v-if="continuable"
        v-model="mode"
        :options="modeOptions"
        block
        aria-label="Continue or start a new session"
      />

      <div v-if="continuing && continuable" class="space-y-1">
        <p class="text-heading-xs font-semibold text-foreground">{{ sessionLabel(continuable) }}</p>
        <p class="text-caption text-muted-foreground">
          {{ endedAgo }}. Everything from here on is filed under it, and the log shows one session.
        </p>
      </div>

      <template v-else>
        <!-- #1437 t8: starting is starting THE session the calendar holds, so prep, play and recap are one record. -->
        <div v-if="candidates.length > 1" class="space-y-1.5">
          <label for="session-start-which" class="text-label-lg font-semibold text-foreground">Which session</label>
          <AppSelect id="session-start-which" v-model="selectedKey" block size="md" aria-label="Which session">
            <option v-for="c in candidates" :key="c.key" :value="c.key">{{ optionLabel(c) }}</option>
          </AppSelect>
        </div>

        <div class="space-y-1.5">
          <label for="session-start-number" class="text-label-lg font-semibold text-foreground">Session number</label>
          <AppInput
            id="session-start-number"
            v-model.number="number"
            type="number"
            size="md"
            placeholder="No number"
          />
          <AppButton
            v-if="number !== null"
            variant="ghost"
            size="inline"
            class="text-caption text-muted-foreground"
            label="Start without a number"
            @click="number = null"
          />
          <p v-else class="text-caption text-muted-foreground">
            An unnumbered session: right for a test or a one-shot. You can number it later from the log.
          </p>
        </div>

        <div class="space-y-1.5">
          <label for="session-start-title" class="text-label-lg font-semibold text-foreground">
            Title <span class="font-normal text-muted-foreground">(optional)</span>
          </label>
          <AppInput id="session-start-title" v-model.trim="title" size="md" placeholder="No title" />
          <p v-if="provenance" class="text-caption text-muted-foreground">{{ provenance }}</p>
        </div>

        <p v-if="lastTime" class="text-caption text-muted-foreground">Last time: {{ lastTime }}</p>
      </template>
    </form>

    <div class="flex shrink-0 justify-end gap-2 px-5 pb-5">
      <AppButton variant="subtle" size="sm" label="Cancel" @click="emit('update:open', false)" />
      <AppButton variant="live" size="sm" :disabled="pending" :label="startLabel" @click="onConfirm" />
    </div>
  </AppModal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { IconEncounter } from "@/lib/icons";
import AppModal from "@/components/common/overlays/AppModal.vue";
import ModalHeader from "@/components/common/overlays/ModalHeader.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import SegmentedControl, { type SegmentedOption } from "@/components/common/controls/SegmentedControl.vue";
import { useCampaignSessions } from "@/composables/sessions/useCampaignSessions";
import { useLocalToday } from "@/composables/calendar/useLocalToday";
import { useSessionStartTarget } from "@/composables/sessions/useSessionStartTarget";
import { sessionLabel } from "@/lib/sessions/sessionLabel";
import {
  continuableSession,
  continueLabel,
  formatEndedAgo,
  formatSessionDay,
  lastPlayedSession,
  prefersContinue,
} from "@/lib/sessions/sessionPrefill";
import { formatStartDay, startOptionsOf, type StartCandidate } from "@/lib/sessions/startTarget";
import type { StartSessionOptions } from "@/composables/campaign/useCampaignSession";

const {
  open,
  pending = false,
  preselect = null,
} = defineProps<{
  open: boolean;
  pending?: boolean;
  /** A candidate's `key` to open on (a plan row's own Start); otherwise the default. */
  preselect?: string | null;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  confirm: [options: StartSessionOptions];
}>();

const { data: log } = useCampaignSessions();
const start = useSessionStartTarget();
const today = useLocalToday();

const number = ref<number | null>(null);
const title = ref("");
const mode = ref<"continue" | "start">("start");
/** When the dialog opened: the break is measured from here, not re-measured each minute. */
const openedAt = ref(Date.now());

const continuable = computed(() => continuableSession(log.value ?? []));
const candidates = computed(() => start.target.candidates);
/** The candidate's `key`; "new" is a fresh session. */
const selectedKey = ref("new");
const selected = computed(() => candidates.value.find((c) => c.key === selectedKey.value) ?? start.target.default);
const continuing = computed(() => mode.value === "continue" && continuable.value !== null);
const endedAgo = computed(() => {
  const text = continuable.value ? formatEndedAgo(continuable.value, openedAt.value) : "";
  return text.charAt(0).toUpperCase() + text.slice(1);
});
const modeOptions = computed<SegmentedOption<"continue" | "start">[]>(() => [
  { value: "continue", label: continuable.value ? continueLabel(continuable.value) : "Continue session" },
  { value: "start", label: selected.value.number !== null ? `Start session ${selected.value.number}` : "Start a new one" },
]);

const last = computed(() => lastPlayedSession(log.value ?? []));
const lastTime = computed(() =>
  last.value ? `${sessionLabel(last.value).replace(": ", ", ")} · ${formatSessionDay(last.value)}` : null,
);

/** Where the pre-filled number and title came from, when they are a planned session's. */
const provenance = computed(() => {
  const c = selected.value;
  if (c.kind !== "session") return null;
  const proposed = c.session.schedule_status === "proposed";
  if (c.date === today.value && !proposed) return "From today's scheduled session.";
  return `From the session ${proposed ? "proposed" : "scheduled"} for ${formatStartDay(c.date)}.`;
});

function optionLabel(c: StartCandidate): string {
  if (c.kind === "new") return "A new session";
  // The name first, so a narrow select cuts the date rather than the evening's name; the number has its own field.
  const name = c.title ?? (c.number !== null ? `Session ${c.number}` : "No title");
  return `${name} · ${c.caption}`;
}

function prefill(c: StartCandidate) {
  number.value = c.number;
  title.value = c.title ?? "";
}

// Choosing another candidate refills number and title, both still editable.
watch(selectedKey, () => prefill(selected.value));

/** The candidate the dialog would open on: the one asked for, while it is still on offer, else the default. */
const opening = computed(() => candidates.value.find((c) => c.key === preselect) ?? start.target.default);

/** What the dialog last filled in on its own, so a late default never replaces the DM's own pick or typing. */
const auto = ref<{ key: string; number: number | null; title: string } | null>(null);
function untouched(): boolean {
  const a = auto.value;
  return a !== null && selectedKey.value === a.key && number.value === a.number && title.value === a.title;
}

// Prefilled each time the dialog opens, from whatever the log and the calendar
// hold then: a number the DM set last week must not outlive the session that
// has since taken it. The choice also re-applies when the rows arrive late
// (the dialog is mounted app-wide) but never over a pick or an edit mid-open.
watch(
  [() => open, () => opening.value.key],
  ([isOpen], [wasOpen]) => {
    if (!isOpen) return;
    if (wasOpen && !untouched()) return;
    selectedKey.value = opening.value.key;
    prefill(opening.value);
    auto.value = { key: selectedKey.value, number: number.value, title: title.value };
    if (wasOpen) return;
    openedAt.value = Date.now();
    // Continue is the default only when it is obviously the same evening.
    mode.value = continuable.value && prefersContinue(continuable.value, openedAt.value) ? "continue" : "start";
  },
  { immediate: true },
);

const startLabel = computed(() => {
  if (continuing.value && continuable.value) return continueLabel(continuable.value);
  return number.value !== null ? `Start session ${number.value}` : "Start session";
});

function onConfirm() {
  if (continuing.value && continuable.value) {
    emit("confirm", { continueId: continuable.value.id });
    return;
  }
  // The candidate says which row or evening it is; number and title are what the DM left in the fields.
  emit("confirm", {
    ...startOptionsOf(selected.value),
    number: number.value,
    title: title.value.trim() || null,
  });
}
</script>
