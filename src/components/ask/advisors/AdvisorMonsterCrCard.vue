<template>
  <AskAdvisorShell
    advisor="monster-cr"
    title="Monster CR"
    :headline="headline"
    :working="working"
    :apply-label="bound && estimate ? `Apply to monster (CR ${estimate.final.cr})` : null"
    @apply="estimate && apply(estimate.final.cr)"
  >
    <div class="flex flex-col gap-3">
      <div class="grid grid-cols-2 gap-3">
        <label class="flex min-w-0 flex-col gap-1">
          <span class="text-eyebrow uppercase text-muted-foreground">Hit points</span>
          <AppInput v-model="hp" type="number" inputmode="numeric" min="1" tone="muted" size="body" block data-testid="advisor-cr-hp" />
        </label>
        <label class="flex min-w-0 flex-col gap-1">
          <span class="text-eyebrow uppercase text-muted-foreground">Armor class</span>
          <AppInput v-model="ac" type="number" inputmode="numeric" min="1" tone="muted" size="body" block data-testid="advisor-cr-ac" />
        </label>
      </div>

      <label class="flex flex-col gap-1">
        <span class="text-eyebrow uppercase text-muted-foreground">Damage per round</span>
        <AppInput v-model="damage" type="number" inputmode="decimal" min="0" tone="muted" size="body" block data-testid="advisor-cr-damage" />
        <span class="text-caption text-muted-foreground">Average damage with every attack of its turn landing.</span>
      </label>

      <div class="flex flex-col gap-1">
        <span class="text-eyebrow uppercase text-muted-foreground">Main damage comes from</span>
        <SegmentedControl v-model="kind" :options="KINDS" size="md" block data-testid="advisor-cr-kind" />
        <AppInput v-model="offence" type="number" inputmode="numeric" tone="muted" size="body" block :aria-label="kind === 'attack' ? 'Attack bonus' : 'Save DC'" :placeholder="kind === 'attack' ? 'Attack bonus, e.g. 5' : 'Save DC, e.g. 13'" data-testid="advisor-cr-offence" />
      </div>
    </div>
  </AskAdvisorShell>
</template>

<script setup lang="ts">
/**
 * The Monster CR advisor (#1449 round 5, design frame 05): hit points, armor class, damage per round and an attack bonus
 * or save DC give a challenge rating, with the working shown. A form with a live answer: free, no model. The maths is
 * `systems/dnd5e/monsterCr/crMethod.ts`. Opened from a monster's editor it starts from that stat block's armor class and
 * average hit points (never its damage, see `startFields.ts`), and Apply writes the rating into the CR field; nothing is saved.
 * Empty or unreadable numbers give a prompt, never a rating built from nothing.
 */
import { computed, ref } from "vue";
import AskAdvisorShell from "@/components/ask/AskAdvisorShell.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import { useAdvisorTarget } from "@/ai/ask/useAdvisorTarget";
import type { AskItem } from "@/composables/ask/askItems";
import { advisorMeta } from "@/lib/ask/askAdvisor";
import { estimateCr, type CrEstimate } from "@/systems/dnd5e/monsterCr/crMethod";
import type { MonsterCrContext } from "@/systems/dnd5e/monsterCr/startFields";

const props = defineProps<{ item: Extract<AskItem, { kind: "advisor" }> }>();

const { bound, start, apply } = useAdvisorTarget<string, MonsterCrContext>(advisorMeta("monster-cr").fillerId, () => props.item.target);

const KINDS = [
  { value: "attack", label: "Attack bonus" },
  { value: "save", label: "Save DC" },
] as const;

const from = start();
const hp = ref(from?.hp != null ? String(from.hp) : "");
const ac = ref(from?.ac != null ? String(from.ac) : "");
const damage = ref("");
const kind = ref<"attack" | "save">("attack");
const offence = ref("");

/** A typed number, or null for blank or unreadable text. */
function num(text: string | number): number | null {
  if (typeof text === "string" && text.trim() === "") return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

const estimate = computed<CrEstimate | null>(() => {
  const h = num(hp.value);
  const a = num(ac.value);
  const d = num(damage.value);
  const o = num(offence.value);
  if (h === null || a === null || d === null || o === null || h < 1 || a < 1 || d < 0) return null;
  return estimateCr({ hp: h, ac: a, damagePerRound: d, ...(kind.value === "attack" ? { attackBonus: o } : { saveDc: o }) });
});

const headline = computed(() => (estimate.value ? `Challenge rating ${estimate.value.final.cr} (estimate)` : "Fill in the numbers below"));

const stepsWord = (steps: number) => {
  const n = Math.abs(steps);
  return `${n === 1 ? "one step" : `${n} steps`} ${steps > 0 ? "up" : "down"}`;
};
const gapWord = (diff: number, table: number, signed: boolean) => {
  const fmt = (v: number) => (signed ? `${v >= 0 ? "+" : "-"}${Math.abs(v)}` : String(v));
  return diff === 0 ? `matches the table's ${fmt(table)}` : `is ${Math.abs(diff)} ${diff > 0 ? "over" : "under"} ${fmt(table)}`;
};
const stepsTail = (steps: number, diff: number, cr: string) =>
  steps === 0 ? (diff === 0 ? `so no change: CR ${cr}.` : `which is under a step, so no change: CR ${cr}.`) : `so ${stepsWord(steps)}: CR ${cr}.`;

const working = computed<string[]>(() => {
  const e = estimate.value;
  if (!e) return ["Hit points, armor class, damage per round and an attack bonus or save DC are needed."];
  const d = e.defensive;
  const o = e.offensive;
  const off = o.kind === "save" ? `save DC ${offence.value.trim()}` : `attack ${num(offence.value)! >= 0 ? "+" : "-"}${Math.abs(num(offence.value)!)}`;
  const lines = [
    `Defensive CR: HP ${hp.value.trim()} sits in the CR ${d.hpBand.cr} band; AC ${ac.value.trim()} ${gapWord(d.acDiff, d.tableAc, false)}, ${stepsTail(d.steps, d.acDiff, d.cr)}`,
    `Offensive CR: ${damage.value.trim()} damage a round sits in the CR ${o.damageBand.cr} band; ${off} ${gapWord(o.diff, o.tableValue, o.kind === "attack")}, ${stepsTail(o.steps, o.diff, o.cr)}`,
    `Average of the two: CR ${e.final.cr}${e.final.tie ? " (exactly halfway, so the higher one)" : ""}. That is ${e.final.xp.toLocaleString("en-US")} XP and a +${e.final.proficiencyBonus} proficiency bonus.`,
  ];
  if (e.offTable) lines.push("Part of this is beyond the end of the table, so it is held at CR 30.");
  lines.push("A step is one row of the table: 0, 1/8, 1/4, 1/2, 1, 2 and on. Traits such as resistances or regeneration are not counted, so real monsters often land a CR higher.");
  return lines;
});
</script>
