<template>
  <div class="flex h-full min-h-0 w-full flex-col">
    <header class="flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-border bg-muted/30 px-4 py-2.5">
      <div class="flex min-w-0 items-center gap-2">
        <FamiliarAvatar class="size-11" :speaking="speaking" :level="beakLevel" />
        <h2 class="text-heading font-semibold text-foreground">Familiar</h2>
        <AppButton as="span" variant="tinted" size="xs" tone="info" emphasis="outline" label="Beta" data-testid="ask-beta" />
      </div>
      <!-- Wraps under the name rather than off a narrow sheet: with Shelf there are four controls. -->
      <div class="ml-auto flex items-center gap-3">
        <AppButton
          v-if="voice.shown"
          variant="ghost"
          size="icon-xs"
          :icon="voice.on ? IconVolume : IconMute"
          icon-size="md"
          :active="voice.on"
          :aria-pressed="voice.on"
          :aria-label="voiceLabel"
          :tooltip="voiceLabel"
          data-testid="ask-voice"
          @click="emit('voice', !voice.on)"
        />
        <AppButton
          v-if="items.length > 0"
          variant="ghost"
          size="inline"
          label="Shelf"
          :active="shelf"
          :aria-pressed="shelf"
          data-testid="ask-shelf"
          @click="emit('shelf', !shelf)"
        />
        <AppButton variant="ghost" size="inline" :label="words ? 'New conversation' : 'Clear'" :disabled="startingOverBlocked" data-testid="ask-new" @click="emit('new')" />
        <AppButton v-if="!docked" variant="ghost" size="icon-xs" :icon="IconClose" icon-size="md" aria-label="Close the Familiar" data-testid="ask-close" @click="emit('close')" />
      </div>
    </header>

    <!-- Where this is asked: the campaign and the page, so an answer is never about the wrong world. -->
    <p class="shrink-0 truncate border-b border-border/60 px-4 py-1.5 text-caption text-muted-foreground" data-testid="ask-context">
      <span class="font-semibold text-foreground">{{ campaignName }}</span>
      <template v-if="pageTitle"> from {{ pageTitle }}</template>
    </p>

    <!-- Why Ooru went quiet, in the context line's own voice. -->
    <p v-if="voice.note" class="shrink-0 border-b border-border/60 px-4 py-1.5 text-caption text-muted-foreground" role="status" data-testid="ask-voice-note">{{ voice.note }}</p>

    <AskWalkProgress v-if="walk?.active" :progress="walk.progress" :spent="walk.spent" @jump="emit('walk-jump', $event)" @leave="emit('walk-leave')" />

    <AskInterviewLine v-if="interview?.active" :can-turn="interview.told" @turn="emit('interview-turn')" @leave="emit('interview-leave')" />

    <!-- The shelf stands in for the thread: before anything is said, and when asked for again. -->
    <div v-if="showShelf" class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3 py-3" data-testid="ask-shelf-view">
      <AskGreeting v-if="words" />
      <FamiliarShelf :words="words" />
    </div>

    <!-- Kept mounted behind the shelf, so it scrolls to and focuses what a choice on the shelf adds. -->
    <AskThread
      :ai-off="!words"
      v-show="!showShelf"
      :items="items"
      :walk="walk"
      :adapters="adapters"
      :running="running"
      :replayable="voice.shown && voice.note === null"
      :playing-text="voice.playingText"
      @replay="emit('replay', $event)"
      @choose="(id, c) => emit('choose', id, c)"
      @hand-off="(id, i) => emit('hand-off', id, i)"
      @confirm="emit('confirm', $event)"
      @cancel="emit('cancel', $event)"
      @adjust="(id, inputs) => emit('adjust', id, inputs)"
      @concept="(id, text) => emit('concept', id, text)"
      @roll="emit('roll', $event)"
      @write-with-ai="emit('write-with-ai', $event)"
      @roll-press="(id, press) => emit('roll-press', id, press)"
      @create="emit('create', $event)"
      @again="emit('again', $event)"
      @act="(id, section, row) => emit('act', id, section, row)"
      @discard="emit('discard', $event)"
      @pick="(id, key, value) => emit('pick', id, key, value)"
      @decide="(id, key, on) => emit('decide', id, key, on)"
      @retry="(id, i) => emit('retry', id, i)"
      @leave="(id, i) => emit('leave', id, i)"
      @credits="emit('credits', $event)"
      @upgrade="emit('upgrade')"
      @rolled="(id, table, roll) => emit('rolled', id, table, roll)"
      @names-again="emit('names-again', $event)"
      @review="emit('review', $event)"
      @walk-way="(id, way) => emit('walk-way', id, way)"
      @walk-decide="emit('walk-decide')"
      @walk-ideas="emit('walk-ideas')"
      @walk-skip="emit('walk-skip', $event)"
      @walk-write="(id, text) => emit('walk-write', id, text)"
      @walk-enhance="(id, text) => emit('walk-enhance', id, text)"
      @walk-again="emit('walk-again', $event)"
      @walk-next="emit('walk-next', $event)"
    />

    <AskComposer v-if="words" ref="composer" :running="running" :line="allowanceLine" :placeholder="(walk ? composerPlaceholder(walk) : null) ?? (interview?.active ? INTERVIEW_PLACEHOLDER : null)" @send="emit('send', $event)" />
  </div>
</template>

<script setup lang="ts">
/** The panel's face: header, where-from chip, the shelf or the thread, and the composer. State and wiring belong to AskPanel. */
import { computed, defineAsyncComponent, ref } from "vue";
import type { AskChoice, AskReportDraft } from "@edge-shared/agent/askContract";
import { IconClose, IconMute, IconVolume } from "@/lib/icons";
import { creditsText } from "@/lib/ask/askCredits";
import FamiliarAvatar from "@/components/ask/FamiliarAvatar.vue";
import type { AskAdapters } from "@/ai/ask/useAskAdapters";
import type { AskItem } from "@/composables/ask/useAskConversation";
import type { RolledPress } from "@/composables/ask/askItems";
import AppButton from "@/components/common/controls/AppButton.vue";
import AskThread from "@/components/ask/AskThread.vue";
import AskGreeting from "@/components/ask/AskGreeting.vue";
import type { RollTableRollResult } from "@/lib/rollTables/rollTableRoll";
import AskComposer from "@/components/ask/AskComposer.vue";
import AskWalkProgress from "@/components/ask/AskWalkProgress.vue";
import AskInterviewLine from "@/components/ask/AskInterviewLine.vue";
import { composerPlaceholder, INTERVIEW_PLACEHOLDER, type AskWalkView } from "@/lib/ask/askWalkCopy";
import type { WalkStopRef } from "@/lib/canon/canonWalk";

// The shelf brings the tables' reads with it, so it loads when first drawn.
const FamiliarShelf = defineAsyncComponent(() => import("@/components/ask/FamiliarShelf.vue"));

const props = defineProps<{
  /** A model may be asked here (`useCanAskInWords`): the greeting, the composer and "New conversation" go with it. */
  words: boolean;
  /** The DM asked for the shelf back over a conversation. */
  shelf: boolean;
  /** In the right-hand dock, whose tab strip closes it: no close of its own. */
  docked?: boolean;
  items: AskItem[];
  adapters: AskAdapters;
  running: boolean;
  /** A generation is in flight: a new conversation would lose its result, so the button waits. */
  startingOverBlocked?: boolean;
  /** Words are arriving: the avatar moves only then. */
  speaking: boolean;
  /** The loudness of Ooru's voice while it plays and can be measured; null to follow `speaking` with the loop. */
  beakLevel?: number | null;
  campaignName: string;
  pageTitle: string | null;
  allowanceLine: string;
  /** "Design it with me" (#1282): its progress line, and what the composer and the cards read. */
  walk?: AskWalkView;
  /** "Tell me your story" (#1282): whether the interview runs, and whether the DM has told enough to turn it into canon. */
  interview?: { active: boolean; told: boolean };
  /** Ooru reading replies aloud: the switch (hidden where voices are off), its price, and why it went quiet. */
  voice: { shown: boolean; on: boolean; perMinute: number | null; note: string | null; playingText: string | null };
}>();
const emit = defineEmits<{
  new: [];
  shelf: [shown: boolean];
  rolled: [itemId: number, table: { name: string; dice: string | null }, roll: RollTableRollResult];
  close: [];
  send: [text: string];
  choose: [itemId: number, choice: AskChoice];
  "hand-off": [itemId: number, index: number];
  confirm: [itemId: number];
  cancel: [itemId: number];
  adjust: [itemId: number, inputs: Record<string, unknown>];
  concept: [itemId: number, text: string];
  roll: [itemId: number];
  "write-with-ai": [itemId: number];
  "roll-press": [itemId: number, press: RolledPress];
  create: [previewId: number];
  again: [previewId: number];
  act: [previewId: number, section: number, row: number];
  discard: [previewId: number];
  pick: [previewId: number, key: string, value: string];
  decide: [itemId: number, key: string, on: boolean];
  retry: [itemId: number, index: number];
  leave: [itemId: number, index: number];
  credits: [needed: number];
  upgrade: [];
  review: [report: AskReportDraft];
  voice: [on: boolean];
  /** Read this reply of Ooru's again. */
  replay: [text: string];
  "names-again": [itemId: number];
  "walk-way": [itemId: number, way: "sections" | "story"];
  "interview-turn": [];
  "interview-leave": [];
  "walk-jump": [stop: WalkStopRef];
  "walk-leave": [];
  "walk-decide": [];
  "walk-ideas": [];
  "walk-skip": [stop: WalkStopRef];
  "walk-write": [blockId: number, text: string];
  "walk-enhance": [blockId: number, text: string];
  "walk-again": [blockId: number];
  "walk-next": [blockId: number];
}>();

const voiceLabel = computed(() => {
  const base = "Ooru reads replies aloud";
  // Priced by the minute of speech, said as such: "a minute" alone read like a line that charges while it is silent.
  return props.voice.perMinute === null ? base : `${base} · about ${creditsText(props.voice.perMinute)} per minute of speech, charged only while it reads`;
});

const showShelf = computed(() => props.shelf || props.items.length === 0);

const composer = ref<InstanceType<typeof AskComposer> | null>(null);
defineExpose({ focus: () => composer.value?.focus() });
</script>
