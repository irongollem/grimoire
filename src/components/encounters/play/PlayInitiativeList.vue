<template>
  <ol class="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-2" aria-label="Initiative order">
    <li v-for="c in store.sortedCombatants" :key="c.instance_id">
      <AppButton
        variant="ghost"
        size="well"
        block
        class="relative"
        :class="isTurn(c) ? 'bg-primary/15 hover:bg-primary/20' : ''"
        :active="c.instance_id === selectedId"
        :aria-current="isTurn(c) ? 'true' : undefined"
        :data-turn="isTurn(c) ? 'true' : undefined"
        @click="emit('select', c.instance_id)"
      >
        <!-- Whose turn it is: a tinted row, the bookmark edge, a bolder name and a "Now" pill, so it reads at a glance in any theme. -->
        <span v-if="isTurn(c)" class="absolute inset-y-1 left-0 w-1.5 rounded-r bg-(--live-ink,var(--primary))" aria-hidden="true"></span>
        <span class="flex w-full items-center gap-2">
          <span class="w-6 shrink-0 text-right font-mono text-label text-muted-foreground">{{ initiativeOf(c) }}</span>
          <PlayPortrait :combatant="c" :factions="store.factions" />
          <span class="flex min-w-0 flex-1 flex-col gap-1 text-left">
            <span class="flex items-center gap-1.5">
              <span class="truncate text-label-lg" :class="[c.hp <= 0 ? 'text-muted-foreground line-through' : '', isTurn(c) ? 'font-bold text-foreground' : '']">{{ c.name }}</span>
              <span
                v-if="isTurn(c)"
                class="shrink-0 rounded-full bg-(--live-ink,var(--primary)) px-1.5 text-eyebrow font-bold uppercase text-primary-foreground"
                data-testid="initiative-now"
              >Now</span>
            </span>
            <span class="h-1 overflow-hidden rounded-full bg-secondary" role="img" :aria-label="`${shown(c).hp} of ${shown(c).max_hp} hit points`">
              <span class="block h-full rounded-full" :class="hpTone(c)" :style="{ width: hpPercent(shown(c)) + '%' }"></span>
            </span>
          </span>
        </span>
      </AppButton>
    </li>
  </ol>
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { RunCombatant } from "@/types/encounter.types";
import PlayPortrait from "./PlayPortrait.vue";
import { hpPercent } from "./playHp";
import { useCombatantHpMax } from "@/composables/party/useHpMax";

/** The initiative column: one compact row per combatant. HP edits stay in the detail card on the right. */
defineProps<{ selectedId: string | null }>();
const emit = defineEmits<{ select: [instanceId: string] }>();

const store = useEncounterRunStore();
// The bar measures against the combatant's maximum with its own conditions on it, never above it.
const { hpOf } = useCombatantHpMax();
const shown = (c: RunCombatant) => {
  const { hp, max } = hpOf(c);
  return { hp, max_hp: max };
};

function isTurn(c: RunCombatant): boolean {
  return store.started && c.instance_id === store.activeCombatant?.instance_id;
}
function initiativeOf(c: RunCombatant): string {
  return c.initiative === null ? "–" : String(c.initiative);
}
function hpTone(c: RunCombatant): string {
  const pct = hpPercent(shown(c));
  if (pct > 50) return "bg-tone-success";
  return pct > 25 ? "bg-tone-caution" : "bg-tone-danger";
}
</script>
