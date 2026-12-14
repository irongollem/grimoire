<template>
  <div class="detail-header">
    <span class="detail-name">{{ trap.name }}</span>
    <AppButton
      variant="ghost"
      size="icon-xs"
      class="ml-2 shrink-0"
      :icon="IconClose"
      label="Close"
      data-testid="trap-detail-close"
      @click="emit('close')"
    />
  </div>

  <div class="detail-scroll">
    <span class="trap-type" :style="{ color: trapTypeColor(trap.trap_type) }">{{ trap.trap_type }}</span>
    <span v-if="trap.trigger_type" class="detail-meta"> · {{ trap.trigger_type }}</span>

    <!-- Roll result banner (reused) -->
    <RunnerRollBanner :last-check="lastCheck" />

    <div class="detail-divider" />

    <!-- DCs -->
    <div class="detail-stats">
      <div v-if="trap.detection_dc" class="detail-stat">
        <span>Detect DC</span>
        <strong>{{ trap.detection_dc }}</strong>
      </div>
      <div v-if="trap.disarm_dc" class="detail-stat">
        <span>Disarm DC</span>
        <strong>{{ trap.disarm_dc }}</strong>
      </div>
      <div v-if="trap.trap_ac" class="detail-stat">
        <span>AC</span>
        <strong>{{ trap.trap_ac }}</strong>
      </div>
      <div v-if="trap.trap_hp" class="detail-stat">
        <span>HP</span>
        <strong>{{ trap.trap_hp }}</strong>
      </div>
    </div>

    <!-- Roll buttons -->
    <div class="detail-divider" />
    <div class="detail-check-grid">
      <AppButton
        v-if="trap.detection_dc"
        variant="tinted"
        tone="neutral"
        size="sm"
        block
        class="justify-between"
        data-testid="trap-check-detect"
        @click="rollTrapD20(0, 'Perception (Detection)')"
      >
        <span>Detect</span>
        <em class="not-italic font-bold text-foreground">DC {{ trap.detection_dc }}</em>
      </AppButton>
      <AppButton
        v-if="trap.disarm_dc"
        variant="tinted"
        tone="neutral"
        size="sm"
        block
        class="justify-between"
        data-testid="trap-check-disarm"
        @click="rollTrapD20(0, 'Thieves\' Tools (Disarm)')"
      >
        <span>Disarm</span>
        <em class="not-italic font-bold text-foreground">DC {{ trap.disarm_dc }}</em>
      </AppButton>
      <AppButton
        v-if="trap.attack_bonus != null"
        variant="tinted"
        tone="primary"
        size="sm"
        block
        class="justify-between"
        data-testid="trap-check-attack"
        @click="rollTrapD20(trap.attack_bonus!, 'Trap Attack')"
      >
        <span>Attack</span>
        <em class="not-italic font-bold text-foreground">{{ trap.attack_bonus! >= 0 ? '+' : '' }}{{ trap.attack_bonus }}</em>
      </AppButton>
      <AppButton
        v-if="trap.save_dc && trap.save_type"
        variant="tinted"
        tone="neutral"
        size="sm"
        block
        class="justify-between"
        data-testid="trap-check-save"
        @click="rollTrapD20(0, trap.save_type + ' Save (Trap)')"
      >
        <span>{{ trap.save_type }} Save</span>
        <em class="not-italic font-bold text-foreground">DC {{ trap.save_dc }}</em>
      </AppButton>
    </div>

    <!-- Damage -->
    <template v-if="trap.damage_entries?.length">
      <div class="detail-divider" />
      <p class="detail-section-label">Damage</p>
      <div class="flex flex-col gap-1 mt-1">
        <div
          v-for="(entry, i) in trap.damage_entries"
          :key="i"
          class="flex items-center gap-2"
        >
          <span class="text-heading-sm font-bold text-foreground">{{ entry.dice }}</span>
          <span v-if="entry.type" class="text-caption text-muted-foreground italic capitalize">{{ entry.type }}</span>
          <AppButton
            v-if="hasRollableDice(entry.dice)"
            variant="tinted"
            tone="danger"
            size="xs"
            class="ml-auto whitespace-nowrap"
            :icon="IconDice"
            :label="actionDiceLabel(entry.dice)"
            data-testid="trap-damage-roll"
            @click="rollActionDamage(entry.dice, trap.name)"
          />
        </div>
      </div>
    </template>

    <!-- Effect description -->
    <template v-if="trap.effect_description">
      <div class="detail-divider" />
      <p class="detail-section-label">Effect</p>
      <p class="detail-trait-desc text-caption text-muted-foreground leading-relaxed">
        <span v-html="renderTraitDesc(trap.effect_description)"></span>
      </p>
    </template>

    <!-- Notes -->
    <div class="detail-divider" />
    <DmNoteBox :key="trap.id" type="trap" :id="trap.id" :label="trap.name" />
  </div>
</template>

<script setup lang="ts">
import { ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import DmNoteBox from "@/components/notes/DmNoteBox.vue";
import RunnerRollBanner from "@/components/encounters/RunnerRollBanner.vue";
import type { CheckMode } from "@/components/encounters/RunnerRollModeToggle.vue";
import { actionDiceLabel, hasRollableDice, useRunnerRolls } from "@/composables/encounters/useRunnerRolls";
import { IconClose, IconDice } from "@/lib/icons";
import { renderTiptapHtml } from "@/lib/tiptap/renderTiptap";
import { TRAP_TYPE_VAR, type TrapEntry } from "@/types/trap.types";

/**
 * A trap on show in the run screen's detail panel (#1437): its DCs, the rolls the DM makes for it, its damage,
 * effect and notes. Keyed by the trap in the parent, so the last roll's banner never outlives the trap it was for.
 */
const { trap, chatSilent } = defineProps<{
  trap: TrapEntry;
  /** The DM's chat setting for the fight, owned by the card. */
  chatSilent: boolean;
}>();

const emit = defineEmits<{ close: [] }>();

// A trap has no mode toggle, so a creature's Advantage never bears on its roll: the mode is always normal.
const rollMode = ref<CheckMode>("normal");
const { lastCheck, rollTrapD20, rollActionDamage } = useRunnerRolls({
  senderName: () => "Encounter",
  rollMode,
  silent: () => chatSilent,
});

function trapTypeColor(trapType: string): string {
  return TRAP_TYPE_VAR[trapType as keyof typeof TRAP_TYPE_VAR] ?? "var(--muted-foreground)";
}

function renderTraitDesc(desc: string): string {
  return renderTiptapHtml(desc);
}
</script>

<style scoped>
@reference "@/assets/main.css";

.detail-header {
  @apply flex items-center justify-between px-3 py-2 border-b border-border shrink-0;
}

.detail-name {
  @apply text-heading-xs font-bold text-foreground truncate;
}

.detail-scroll {
  @apply min-h-0 flex-1 overflow-y-auto p-3 flex flex-col gap-2;
}

.detail-meta {
  @apply text-caption text-muted-foreground italic capitalize;
}

.detail-divider {
  @apply border-t border-border/60 my-1;
}

.detail-stats {
  @apply grid grid-cols-2 gap-1;
}

.detail-stat {
  @apply flex flex-col bg-muted/40 rounded px-2 py-1;
}

.detail-stat span {
  @apply text-eyebrow text-muted-foreground;
}

.detail-stat strong {
  @apply text-heading-sm font-bold text-foreground;
}

.detail-check-grid {
  @apply grid grid-cols-2 gap-1;
}

.detail-section-label {
  @apply text-eyebrow font-bold text-muted-foreground mt-1;
}

.detail-trait-desc {
  @apply text-caption text-muted-foreground leading-relaxed;
}

.trap-type {
  font-family: var(--font-fell, serif);
  font-size: 0.625rem;
  font-weight: 500;
}
</style>
