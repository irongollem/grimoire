<template>
  <!-- Hidden roll (dm_roll) — only visible to the DM -->
  <div
    v-if="isDmRoll"
    class="max-w-[90%] rounded-lg px-3 py-2 border border-dashed border-tone-arcane/50 bg-tone-arcane/8"
  >
    <!-- DM-only badge -->
    <div class="flex items-center gap-1 mb-1.5">
      <IconHide class="h-3 w-3 text-ink-arcane  shrink-0" />
      <span class="text-eyebrow text-ink-arcane  ">HIDDEN ROLL</span>
    </div>
    <!-- Sender row -->
    <p class="text-label text-foreground/60 mb-1">
      <span class="font-semibold text-ink-arcane ">{{ senderName }}</span>
      {{ " " }}rolled <span class="text-ink-arcane/70 ">{{ roll.label }}</span>
    </p>
    <!-- Flavor line -->
    <p
      v-if="flavorSkillLabel || flavorText"
      class="text-body text-foreground/85 italic leading-snug mb-2"
    >
      <span
        v-if="flavorSkillLabel"
        class="text-label font-semibold text-ink-arcane  not-italic"
      >
        {{ flavorSkillLabel }}:
      </span>
      {{ flavorText }}
    </p>
    <!-- Total + breakdown -->
    <div class="flex items-center gap-3">
      <div
        class="shrink-0 flex flex-col items-center justify-center w-14 h-14 rounded-lg border"
        :class="
          roll.isCrit
            ? 'border-tone-caution/50 bg-tone-caution/10'
            : roll.isFumble
              ? 'border-destructive/50 bg-destructive/10'
              : 'border-tone-arcane/50 bg-tone-arcane/10'
        "
      >
        <span
          class="text-title font-bold leading-none"
          :class="
            roll.isCrit
              ? 'text-ink-caution'
              : roll.isFumble
                ? 'text-destructive'
                : 'text-ink-arcane '
          "
        >{{ roll.total ?? "?" }}</span>
        <span v-if="roll.correction" class="text-caption-sm text-muted-foreground line-through" data-testid="roll-was-total">{{ roll.correction.was.total }}</span>
        <span v-if="roll.isCrit" class="text-eyebrow text-ink-caution mt-0.5">CRIT</span>
        <span v-else-if="roll.isFumble" class="text-eyebrow text-destructive mt-0.5">FAIL</span>
      </div>
      <div class="flex-1 min-w-0">
        <div v-if="roll.breakdown?.length" class="flex flex-wrap gap-1 mb-1">
          <span
            v-for="(d, i) in roll.breakdown"
            :key="i"
            class="text-label px-1.5 py-0.5 rounded"
            :class="d.dropped ? 'line-through text-muted-foreground/30 bg-muted/30' : 'bg-tone-arcane/20 text-ink-arcane '"
          >{{ d.val }}</span>
          <span
            v-if="roll.modifier !== 0"
            class="text-label text-ink-arcane  px-1"
          >{{ roll.modifier > 0 ? `+${roll.modifier}` : roll.modifier }}</span>
        </div>
        <div class="flex flex-wrap items-center gap-x-2">
          <p class="text-caption-sm text-muted-foreground/50">
            <span
              v-if="serverRolled"
              data-testid="server-rolled-mark"
              title="Rolled by Grimoire"
              class="inline-flex items-center gap-0.5"
            >
              <IconShieldCheck class="h-3 w-3 shrink-0" aria-hidden="true" />Rolled by Grimoire<span aria-hidden="true"> · </span>
            </span>{{ timeLabel }}
          </p>
          <ChatRollCorrection
            v-if="canCorrect && messageId"
            :message-id="messageId"
            :roll="roll"
            :server-rolled="serverRolled"
          />
        </div>
        <ChatRollCorrectedNote v-if="roll.correction" :roll="roll" />
      </div>
    </div>
  </div>

  <!-- Regular roll -->
  <div
    v-else
    class="max-w-[90%] rounded-lg px-3 py-2"
    :class="
      isOwn
        ? 'bg-primary/15 border border-primary/20'
        : 'bg-muted/60 border border-border'
    "
  >
    <!-- Sender row -->
    <p class="text-label text-muted-foreground mb-1.5">
      <span class="font-semibold text-primary">{{ senderName }}</span>
      <span v-if="isWhisper" class="text-ink-caution"> whispers</span>
      {{ " " }}rolled <span class="text-primary/70">{{ roll.label }}</span>
    </p>
    <!-- Horizontal layout: total left, breakdown right -->
    <div class="flex items-center gap-3">
      <!-- Big total -->
      <div
        class="shrink-0 flex flex-col items-center justify-center w-14 h-14 rounded-lg border"
        :class="
          roll.isCrit
            ? 'border-tone-caution/50 bg-tone-caution/10'
            : roll.isFumble
              ? 'border-destructive/50 bg-destructive/10'
              : isOwn
                ? 'border-primary/30 bg-primary/10'
                : 'border-border bg-muted/40'
        "
      >
        <span
          class="text-title font-bold leading-none"
          :class="
            roll.isCrit
              ? 'text-ink-caution'
              : roll.isFumble
                ? 'text-destructive'
                : 'text-foreground'
          "
        >{{ roll.total ?? "?" }}</span>
        <span v-if="roll.correction" class="text-caption-sm text-muted-foreground line-through" data-testid="roll-was-total">{{ roll.correction.was.total }}</span>
        <span
          v-if="roll.isCrit"
          class="text-eyebrow text-ink-caution mt-0.5"
        >CRIT</span>
        <span
          v-else-if="roll.isFumble"
          class="text-eyebrow text-destructive mt-0.5"
        >FAIL</span>
      </div>
      <!-- Breakdown + meta -->
      <div class="flex-1 min-w-0">
        <div
          v-if="roll.breakdown?.length"
          class="flex flex-wrap gap-1 mb-1"
        >
          <span
            v-for="(d, i) in roll.breakdown"
            :key="i"
            class="text-label px-1.5 py-0.5 rounded"
            :class="
              d.dropped
                ? 'line-through text-muted-foreground/30 bg-muted/30'
                : 'bg-muted text-foreground'
            "
          >{{ d.val }}</span>
          <span
            v-if="roll.modifier !== 0"
            class="text-label text-primary px-1"
          >
            {{
              roll.modifier > 0
                ? `+${roll.modifier}`
                : roll.modifier
            }}
          </span>
        </div>
        <div class="flex flex-wrap items-center gap-x-2">
          <p class="text-caption-sm text-muted-foreground/50">
            <span
              v-if="serverRolled"
              data-testid="server-rolled-mark"
              title="Rolled by Grimoire"
              class="inline-flex items-center gap-0.5"
            >
              <IconShieldCheck class="h-3 w-3 shrink-0" aria-hidden="true" />Rolled by Grimoire<span aria-hidden="true"> · </span>
            </span>{{ timeLabel }}
          </p>
          <ChatRollCorrection
            v-if="canCorrect && messageId"
            :message-id="messageId"
            :roll="roll"
            :server-rolled="serverRolled"
          />
        </div>
        <ChatRollCorrectedNote v-if="roll.correction" :roll="roll" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { IconHide, IconShieldCheck } from '@/lib/icons';
import ChatRollCorrectedNote from './ChatRollCorrectedNote.vue';
import ChatRollCorrection from './ChatRollCorrection.vue';
import type { RollMetadata } from '@/types/chat.types';

const {
  isDmRoll = false,
  isOwn = false,
  isWhisper = false,
  serverRolled = false,
  canCorrect = false,
  messageId = null,
  senderName,
  roll,
  flavorSkillLabel = null,
  flavorText = null,
  timeLabel,
} = defineProps<{
  isDmRoll?: boolean;
  isOwn?: boolean;
  isWhisper?: boolean;
  /** A roll the server made (#1204): shows the "Rolled by Grimoire" mark. */
  serverRolled?: boolean;
  /** The DM may correct this card (#1437 t11). */
  canCorrect?: boolean;
  messageId?: string | null;
  senderName: string | null;
  roll: RollMetadata;
  /** For dm_roll: skill label from the preceding system/flavor message. */
  flavorSkillLabel?: string | null;
  /** For dm_roll: body text from the preceding system/flavor message. */
  flavorText?: string | null;
  timeLabel: string;
}>();
</script>
