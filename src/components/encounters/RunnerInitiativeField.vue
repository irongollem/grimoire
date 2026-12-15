<template>
  <span v-if="!editable && combatant.initiative !== null" class="init-num" data-testid="row-init">
    {{ combatant.initiative }}
    <span v-if="tied" class="init-tie-note" :title="tieHint">tie</span>
  </span>
  <span v-else class="init-field">
    <input
      type="number"
      :value="combatant.initiative ?? ''"
      placeholder="—"
      class="init-input"
      :class="{ 'is-tied': tied }"
      :title="tied ? tieHint : undefined"
      :aria-label="tied ? `Initiative for ${combatant.name}, tied` : `Initiative for ${combatant.name}`"
      @change="(e) => store.setInitiative(combatant.instance_id, Number((e.target as HTMLInputElement).value))"
    />
    <button
      v-if="combatant.initiative === null"
      type="button"
      class="init-roll-btn"
      :disabled="store.rollingInitiative"
      :title="`Roll initiative for ${combatant.name}`"
      :aria-label="`Roll initiative for ${combatant.name}`"
      @click.stop="store.rollInitiative(combatant.instance_id)"
    >
      <IconDiceRoll class="h-3 w-3" />
    </button>
    <span v-if="tied" class="init-tie" :title="tieHint" aria-hidden="true">tie</span>
  </span>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { IconDiceRoll } from "@/lib/icons";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { RunCombatant } from "@/types/encounter.types";

/** `editable=false` with a value set is the plain number and its tie marker (a card that only reads the order). A blank value stays the field, so it can still be rolled. */
const { combatant, editable = true } = defineProps<{ combatant: RunCombatant; editable?: boolean }>();

const store = useEncounterRunStore();

// Initiative entry + a per-combatant roll button. The value stays editable all fight; the die is only for a
// blank one (a slow player), since re-rolling a set value is "Roll initiative again" in More.
// Equal totals are ordered by Dexterity (higher first), then as the list already
// stands. Marking them tells the DM where that call was made, and editing either
// value is how they overrule it: monsters are the DM's to order, and players
// settle theirs among themselves.
const tied = computed(() => store.tiedInstanceIds.has(combatant.instance_id));
const tieHint = "Tied. Higher Dexterity goes first. Change a value to reorder.";
</script>

<style scoped>
@reference "@/assets/main.css";

.init-field {
  @apply inline-flex flex-wrap items-center justify-center gap-x-1;
}

.init-num { @apply text-heading-sm font-bold text-foreground text-center; }
.init-tie-note { @apply block text-caption-sm font-normal text-ink-caution; }

.init-input {
  @apply w-10 text-center bg-muted border border-border rounded px-1 py-0.5 text-heading-sm font-bold text-foreground focus:outline-none focus:ring-1 focus:ring-ring;
}

.init-input.is-tied {
  @apply border-tone-caution/60;
}

.init-tie {
  @apply basis-full text-center text-caption leading-none text-ink-caution font-semibold;
}

.init-roll-btn {
  @apply flex items-center justify-center shrink-0 rounded border border-border bg-muted/60 p-0.5 text-muted-foreground transition-colors hover:text-foreground hover:border-foreground/30 disabled:opacity-40 disabled:cursor-not-allowed;
}
</style>
