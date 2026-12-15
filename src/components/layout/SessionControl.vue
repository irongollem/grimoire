<template>
  <!-- At rest the app needs no label: prep *is* the app. What needs saying is
       the thing you can start. Once it is running the control stops being a
       button and becomes a status the DM can read at a glance — which is the
       whole complaint about the segmented pair it replaces, where flipping to
       PLAY changed one segment's tint and nothing else on screen. -->
  <div class="w-full">
    <AppButton
      v-if="!isRunning"
      variant="subtle"
      :size="size === 'md' ? 'md' : 'xs'"
      block
      class="font-cinzel font-bold tracking-widest"
      :disabled="pending || !campaign.activeCampaignId"
      label="Start session"
      @click="onStart"
    />

    <div
      v-else
      class="flex items-center gap-2 rounded border border-primary/50 bg-primary/10"
      :class="size === 'md' ? 'px-3 py-2' : 'px-2 py-1 max-md:py-2'"
      data-live
    >
      <AppButton
        variant="ghost"
        size="inline"
        class="min-w-0 flex-1 gap-2"
        data-test="session-chip"
        aria-haspopup="dialog"
        :aria-label="chipLabel"
        @click="openSheet"
      >
        <!-- A session left running swaps the dot for a caution glyph: on a phone the notice itself lives in the sheet, and this is the cue to open it. -->
        <IconWarning v-if="stale" class="h-3 w-3 shrink-0 text-tone-caution" data-test="stale-cue" aria-hidden="true" />
        <span
          v-else
          class="h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
          :class="{ 'animate-pulse': !reduced }"
          aria-hidden="true"
        />
        <!-- A phone's top bar has no room for the words: the dot and the clock
             say it, and the sheet behind them has the rest, End included. -->
        <span
          class="flex-1 truncate text-left font-cinzel font-bold uppercase tracking-widest text-primary"
          :class="size === 'md' ? 'text-xs' : 'text-2xs max-md:hidden'"
          data-test="session-chip-label"
        >
          {{ liveLabel }}
        </span>
        <!-- Elapsed time is what makes a session nobody ended obvious. A
             three-day-old clock reads as wrong on sight, where a lit segment
             never did. -->
        <span class="shrink-0 font-mono text-2xs tabular-nums" :class="stale ? 'text-tone-caution' : 'text-primary/90'">{{ elapsed }}</span>
      </AppButton>
      <AppButton
        variant="ghost"
        size="inline"
        class="shrink-0"
        :class="{ 'max-md:hidden': size === 'sm' }"
        tooltip="End session"
        aria-label="End session"
        :disabled="pending"
        @click="endOpen = true"
      >
        <IconClose class="h-3 w-3" />
      </AppButton>
    </div>
    <!-- One quiet line, never a modal: a session forgotten overnight buries the next one. A phone's top bar has no room
         for it (it made the bar four lines tall), so at size sm it lives in the session sheet, one tap behind the chip. -->
    <StaleSessionNotice
      v-if="isRunning && stale && startedAt"
      class="mt-1 px-1"
      :class="{ 'max-md:hidden': size === 'sm' }"
      :started-at="startedAt"
      @end="endOpen = true"
    />
  </div>

  <SessionSheet
    v-if="sheetWanted"
    v-model:open="sheetOpen"
    :title="liveLabel"
    :elapsed="elapsed"
    :stale-since="stale ? startedAt : null"
    @end="endOpen = true"
  />

  <SessionEndDialog
    v-if="isRunning"
    :open="endOpen"
    :pending="pending"
    @recap="endWithRecap"
    @plain="endPlain"
    @keep="endOpen = false"
  />

  <SessionStartDialog
    v-model:open="confirmOpen"
    :pending="pending"
    @confirm="confirmStart"
  />
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onUnmounted, ref, watch } from "vue";
import { useCampaignStore } from "@/stores/campaign";
import { formatSessionElapsed, type StartSessionOptions } from "@/composables/campaign/useCampaignSession";
import { useSessionActions } from "@/composables/sessions/useSessionActions";
import { sessionShortLabel } from "@/lib/sessions/sessionLabel";
import { isStaleSession, runningSinceLabel } from "@/lib/sessions/staleSession";
import { useEndRunningSession } from "@/composables/sessions/useEndRunningSession";
import { prefersReducedMotion } from "@/lib/motion";
import { IconClose, IconWarning } from "@/lib/icons";
import AppButton from "@/components/common/controls/AppButton.vue";
import StaleSessionNotice from "@/components/sessions/live/StaleSessionNotice.vue";
import SessionEndDialog from "@/components/sessions/live/SessionEndDialog.vue";
import SessionStartDialog from "@/components/layout/SessionStartDialog.vue";

// Loaded on the first tap: the sheet carries the note editor, which a DM's cold load has no room for.
const SessionSheet = defineAsyncComponent(() => import("@/components/sessions/live/SessionSheet.vue"));

const { size = "sm" } = defineProps<{
  /** sm = chrome scale (sidebar, top bar); md = the More sheet. */
  size?: "sm" | "md";
}>();

const campaign = useCampaignStore();
const { session, isRunning, startedAt, pending, startSession } = useSessionActions();

const reduced = prefersReducedMotion();
const confirmOpen = ref(false);
const sheetWanted = ref(false);
const sheetOpen = ref(false);
function openSheet() {
  sheetWanted.value = true;
  sheetOpen.value = true;
}
// Ended here or on another device: there is no session left to show.
watch(isRunning, (running) => {
  if (!running) sheetOpen.value = false;
});

// The clock only needs to be right to the minute, so it ticks once a minute.
// A per-second timer would repaint the chrome 60× more often to render digits
// that do not change.
const now = ref(Date.now());
const tick = setInterval(() => (now.value = Date.now()), 60_000);
onUnmounted(() => clearInterval(tick));

const liveLabel = computed(() =>
  session.value && session.value.number !== null ? `${sessionShortLabel(session.value)} live` : "Session live",
);
const elapsed = computed(() => formatSessionElapsed(startedAt.value, now.value));

/** Every start asks: the number and title are the session's name in the log,
 *  and the only moment the DM is certain to be looking at it. */
function onStart() {
  confirmOpen.value = true;
}

async function confirmStart(options: StartSessionOptions) {
  confirmOpen.value = false;
  if (await startSession(options)) now.value = Date.now();
}

// Ending closes the session row and nothing else: combat and quests carry on. The X only asks (#1437): the
// choice in the dialog is what ends it.
const { endOpen, endPlain, endWithRecap } = useEndRunningSession();
const stale = computed(() => isStaleSession(startedAt.value, now.value));
const chipLabel = computed(() => {
  const since = stale.value && startedAt.value ? `${runningSinceLabel(startedAt.value)}, ` : "";
  return `${liveLabel.value}, ${elapsed.value}, ${since}open the session`;
});
</script>
