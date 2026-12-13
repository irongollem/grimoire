<template>
  <div class="detail-header">
    <span class="detail-name">{{ trap.name }}</span>
    <button class="detail-close" @click="emit('close')">×</button>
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
      <button
        v-if="trap.detection_dc"
        type="button"
        class="detail-check-btn"
        @click="rollTrapD20(0, 'Perception (Detection)')"
      >
        <span>Detect</span>
        <em>DC {{ trap.detection_dc }}</em>
      </button>
      <button
        v-if="trap.disarm_dc"
        type="button"
        class="detail-check-btn"
        @click="rollTrapD20(0, 'Thieves\' Tools (Disarm)')"
      >
        <span>Disarm</span>
        <em>DC {{ trap.disarm_dc }}</em>
      </button>
      <button
        v-if="trap.attack_bonus != null"
        type="button"
        class="detail-check-btn trait-atk-btn"
        @click="rollTrapD20(trap.attack_bonus!, 'Trap Attack')"
      >
        <span>Attack</span>
        <em>{{ trap.attack_bonus! >= 0 ? '+' : '' }}{{ trap.attack_bonus }}</em>
      </button>
      <button
        v-if="trap.save_dc && trap.save_type"
        type="button"
        class="detail-check-btn"
        @click="rollTrapD20(0, trap.save_type + ' Save (Trap)')"
      >
        <span>{{ trap.save_type }} Save</span>
        <em>DC {{ trap.save_dc }}</em>
      </button>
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
          <button
            v-if="hasRollableDice(entry.dice)"
            type="button"
            class="trait-roll-btn trait-dmg-btn ml-auto"
            @click="rollActionDamage(entry.dice, trap.name)"
          >🎲 {{ actionDiceLabel(entry.dice) }}</button>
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
import DmNoteBox from "@/components/notes/DmNoteBox.vue";
import RunnerRollBanner from "@/components/encounters/RunnerRollBanner.vue";
import type { CheckMode } from "@/components/encounters/RunnerRollModeToggle.vue";
import { actionDiceLabel, hasRollableDice, useRunnerRolls } from "@/composables/encounters/useRunnerRolls";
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

.detail-close {
  @apply text-muted-foreground hover:text-foreground transition-colors text-xl leading-none shrink-0 ml-2;
}

.detail-scroll {
  @apply flex-1 overflow-y-auto p-3 flex flex-col gap-2;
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

.detail-check-btn {
  @apply flex items-center justify-between bg-muted/30 rounded px-2 py-1 hover:bg-primary/10 hover:border-primary/30 border border-transparent transition-colors cursor-pointer;
}

.detail-check-btn span {
  @apply text-eyebrow text-muted-foreground truncate;
}

.detail-check-btn em {
  @apply text-label-lg font-bold not-italic text-foreground shrink-0 ml-1;
}

.detail-section-label {
  @apply text-eyebrow font-bold text-muted-foreground mt-1;
}

.trait-roll-btn {
  @apply inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-label font-semibold cursor-pointer transition-colors whitespace-nowrap;
}

.trait-atk-btn {
  @apply bg-primary/15 text-primary border border-primary/30 hover:bg-primary/25;
}

.trait-dmg-btn {
  @apply bg-destructive/15 text-destructive border border-destructive/30 hover:bg-destructive/25;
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
