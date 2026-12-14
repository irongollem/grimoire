<template>
  <!-- The row is its own container, so the same markup is compact in a 16rem column and full in a wide centre.
       No prop picks the layout: `.row-compact-only` and `.row-full-only` swap at 30rem of the row's own width. -->
  <div class="roster-wrap" :data-row-id="combatant.instance_id">
    <div
      class="roster-row"
      :class="{ 'is-active': active, 'is-dead': dead, 'is-selected': selected, 'is-picked': picked }"
      :style="{ '--faction-color': factionColor }"
      role="button"
      tabindex="0"
      :aria-label="`${combatant.name}, open`"
      :aria-current="active ? 'true' : undefined"
      :data-turn="active ? 'true' : undefined"
      @click="emit('select', combatant.instance_id)"
      @keydown.enter.self="emit('select', combatant.instance_id)"
      @keydown.space.self.prevent="emit('select', combatant.instance_id)"
    >
      <span class="row-pick" data-testid="row-pick" @click.stop>
        <AppCheckbox
          :model-value="picked"
          size="sm"
          :aria-label="`Select ${combatant.name}`"
          @update:model-value="emit('pick', combatant.instance_id)"
        />
      </span>

      <div class="row-init" data-testid="row-init-cell" @click.stop>
        <RunnerInitiativeField :combatant="combatant" />
      </div>

      <div class="row-portrait">
        <CombatantPortrait :combatant="combatant" :factions="factions" size="md" />
        <span class="row-reveal" data-testid="row-reveal" @click.stop>
          <CombatantRevealButton :combatant="combatant" />
        </span>
      </div>

      <div class="row-main">
        <div class="row-name-line">
          <span class="row-name" :class="{ 'is-now': active }">{{ combatant.name }}</span>
          <span v-if="active" class="row-now" data-testid="initiative-now">Now</span>
          <RunnerStandInTag :combatant="combatant" />
          <span class="row-type row-full-only" data-testid="row-type">{{ typeLabel }}</span>
          <span v-if="wildshape" class="row-wild" title="Wild Shape">🐺 {{ wildshape.beast_name }}</span>
          <span v-if="dead" class="row-dead">☠</span>
          <CombatantSurprisedToggle :combatant="combatant" />
        </div>
        <RunnerRollStatus :combatant="combatant" />
        <p class="row-summary row-compact-only empty:hidden" data-testid="row-detail">
          <span v-if="summary">{{ summary }}</span>
          <span v-if="reactionSpent" title="Reaction used">⚡</span>
        </p>
        <div class="row-conditions row-full-only" data-testid="row-conditions" @click.stop>
          <RunnerConditionBadges :combatant="combatant" />
        </div>
      </div>

      <div class="row-hp">
        <span class="row-hp-compact row-compact-only">
          <span class="row-hp-num" data-testid="row-hp">{{ displayHp }}/{{ displayMaxHp }}</span>
          <span v-if="displayTempHp" class="row-temp">+{{ displayTempHp }}</span>
          <span
            v-if="flash"
            :key="flash.id"
            class="row-flash"
            :class="flash.delta < 0 ? 'is-damage' : 'is-heal'"
            data-testid="row-flash"
            @animationend="flash = undefined"
          >{{ flash.delta > 0 ? "+" : "" }}{{ flash.delta }}</span>
        </span>
        <span class="row-full-only" data-testid="row-hp-box" @click.stop><CombatantHpBox :combatant="combatant" size="xs" /></span>
        <span class="row-bar" aria-hidden="true">
          <span class="row-bar-fill" :class="`is-${tone}`" :style="{ width: `${fraction * 100}%` }" />
        </span>
      </div>

      <span class="row-ac" data-testid="row-ac">AC {{ displayAc }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import CombatantHpBox from "@/components/encounters/CombatantHpBox.vue";
import CombatantPortrait from "@/components/encounters/CombatantPortrait.vue";
import CombatantRevealButton from "@/components/encounters/CombatantRevealButton.vue";
import CombatantSurprisedToggle from "@/components/encounters/CombatantSurprisedToggle.vue";
import RunnerConditionBadges from "@/components/encounters/RunnerConditionBadges.vue";
import RunnerInitiativeField from "@/components/encounters/RunnerInitiativeField.vue";
import RunnerRollStatus from "@/components/encounters/RunnerRollStatus.vue";
import RunnerStandInTag from "@/components/encounters/RunnerStandInTag.vue";
import { useRunnerCombatant } from "@/composables/encounters/useRunnerCombatant";
import { useRunnerConditions } from "@/composables/encounters/useRunnerConditions";
import { conditionSummary, hpFraction, hpTone } from "@/lib/encounters/combatantRowSummary";
import type { FactionColor, RunCombatant } from "@/types/encounter.types";

/**
 * One combatant in the roster (#1437). One component for every width: under 30rem of its own width (the map's left
 * column, a phone) it is the compact row, from 30rem (the roster in the centre of a map-less fight) the full one.
 * A click on the row picks it for the card (`select`); the controls inside act in place and stop that click.
 */
const { combatant, factions, active = false, selected = false, picked = false } = defineProps<{
  combatant: RunCombatant;
  factions: readonly FactionColor[];
  /** It is this creature's turn. */
  active?: boolean;
  /** Its card is the one open. */
  selected?: boolean;
  /** In the group the action bar acts on. */
  picked?: boolean;
}>();

const emit = defineEmits<{ select: [id: string]; pick: [id: string] }>();

const { wildshape, displayHp, displayMaxHp, displayTempHp, displayAc } = useRunnerCombatant(() => combatant);
const { displayConditions, pcConcentration } = useRunnerConditions(() => combatant);

const dead = computed(() => combatant.type === "monster" && combatant.hp === 0);
const reactionSpent = computed(() => combatant.reactionUsed === true);
const typeLabel = computed(() => (combatant.type === "player" ? "PC" : combatant.npc_id ? "NPC" : "Monster"));
const factionColor = computed(() => factions.find((f) => f.id === combatant.faction_id)?.color ?? "#3D3D3D");
const fraction = computed(() => hpFraction(displayHp.value, displayMaxHp.value));
const tone = computed(() => hpTone(displayHp.value, displayMaxHp.value));

const concentration = computed(() => pcConcentration.value ?? combatant.concentration?.spellName ?? null);
/** The compact row's one summary line: conditions, concentration. (Surprise, wild shape and the roll chip have their own marks on the name line.) */
const summary = computed(() =>
  [conditionSummary(displayConditions.value), concentration.value ? `✦ ${concentration.value}` : ""]
    .filter((part) => part !== "")
    .join(" · "),
);

// Flash whenever the shown HP moves, whoever moved it. Not on a change of form: Wild Shape swaps which HP pool is
// shown (30/30 to a 13 HP wolf) and nobody was hurt or healed.
const flash = ref<{ delta: number; id: number } | undefined>(undefined);
const inBeastForm = computed(() => !!wildshape.value);
watch([displayHp, inBeastForm], ([now, shaped], [before, wasShaped]) => {
  if (shaped !== wasShaped) return;
  if (now !== before) flash.value = { delta: now - before, id: Date.now() };
});
</script>

<style scoped>
@reference "@/assets/main.css";

.roster-wrap {
  container: roster-row / inline-size;
  border-bottom: 1px solid theme(colors.border / 50%);
}

.roster-row {
  display: grid;
  /* Compact: the name gets the whole width of a 16rem column; HP and AC sit under it. */
  grid-template-columns: 1.25rem minmax(2rem, auto) 2.5rem minmax(0, 1fr) auto;
  grid-template-areas: "pick init portrait main main" "pick init portrait hp ac";
  row-gap: 0.125rem;
  align-items: center;
  column-gap: 0.5rem;
  min-height: 3.5rem;
  padding: 0.375rem 0.75rem 0.375rem 0.875rem;
  position: relative;
  cursor: pointer;
  transition: background-color 0.15s;
}
.roster-row:hover { @apply bg-muted/20; }
.roster-row::before {
  content: "";
  position: absolute;
  inset-block: 0;
  left: 0;
  width: 0.1875rem;
  border-radius: 0 0.125rem 0.125rem 0;
  background-color: var(--faction-color);
}
.roster-row.is-selected { @apply bg-muted/40; }
.roster-row.is-picked { @apply bg-primary/5; }
.roster-row.is-active { @apply bg-primary/10; }
.roster-row.is-active::before { width: 0.375rem; @apply bg-primary; }
.roster-row.is-dead { @apply opacity-40; }

.row-pick { grid-area: pick; @apply flex justify-center; }
.row-init { grid-area: init; @apply flex items-center justify-center; }
.row-portrait { grid-area: portrait; position: relative; width: 2.5rem; height: 2.5rem; }
/* Hangs off the portrait's corner, large enough for a thumb. */
.row-reveal { position: absolute; right: -0.5rem; bottom: -0.5rem; }
.row-main { grid-area: main; @apply flex min-w-0 flex-col gap-0.5; }
.row-hp { grid-area: hp; position: relative; @apply flex min-w-0 flex-col items-stretch gap-0.5; }
.row-ac { grid-area: ac; @apply text-caption text-muted-foreground text-right self-end; }

.row-name-line { @apply flex min-w-0 flex-wrap items-center gap-1.5; }
.row-name { flex: 1 1 100%; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; line-height: 1.15; @apply min-w-0 text-label font-semibold text-foreground; }
.row-name.is-now { @apply font-bold; }
.row-now {
  @apply shrink-0 rounded-full bg-(--live-ink,var(--primary)) px-1.5 text-eyebrow font-bold uppercase text-primary-foreground;
}
.row-type { @apply rounded bg-muted px-1.5 py-0.5 text-eyebrow font-bold uppercase text-muted-foreground; }
.row-wild { @apply text-caption-sm italic text-ink-caution; }
.row-dead { @apply text-xs text-destructive; }
.row-summary { @apply truncate text-caption text-muted-foreground; }
.row-conditions { @apply flex flex-wrap items-center gap-1; }

.row-hp-compact { position: relative; @apply inline-flex items-baseline gap-1; }
.row-hp-num { @apply text-heading-sm font-bold text-foreground; }
.row-temp { @apply text-caption font-bold text-ink-info; }
.row-bar { @apply block h-1 w-full overflow-hidden rounded-full bg-muted; }
.row-bar-fill { @apply block h-full rounded-full; }
.row-bar-fill.is-success { @apply bg-tone-success; }
.row-bar-fill.is-caution { @apply bg-tone-caution; }
.row-bar-fill.is-danger { @apply bg-destructive; }

@keyframes row-flash {
  0%   { opacity: 1; transform: translateY(0); }
  70%  { opacity: 1; transform: translateY(-0.25rem); }
  100% { opacity: 0; transform: translateY(-0.625rem); }
}
.row-flash {
  position: absolute;
  top: -0.25rem;
  right: 0;
  font-family: var(--font-cinzel);
  font-size: 1rem;
  font-weight: 800;
  pointer-events: none;
  animation: row-flash 2.5s ease-in forwards;
  z-index: 10;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.6);
  white-space: nowrap;
}
.row-flash.is-damage { @apply text-destructive; }
.row-flash.is-heal { @apply text-ink-success; }

/* The width contract: compact below 30rem of the row's own width, full from it. Tested in PlayRosterRow.test.ts. */
.row-full-only { display: none; }
@container roster-row (min-width: 30rem) {
  .row-compact-only { display: none; }
  .row-name { flex: 0 1 auto; -webkit-line-clamp: 1; line-clamp: 1; @apply text-heading-sm; }
  .row-full-only { display: revert; }
  .row-conditions.row-full-only { display: flex; }
  .row-hp .row-full-only { display: inline-flex; }
  .row-hp-compact { display: none; }
  .roster-row {
    grid-template-columns: 1.25rem 4.75rem 2.5rem minmax(0, 1fr) 12.5rem 3rem;
    grid-template-areas: "pick init portrait main hp ac";
    row-gap: 0;
  }
  .row-ac { @apply text-heading-sm font-bold text-foreground text-center; }
}
</style>
