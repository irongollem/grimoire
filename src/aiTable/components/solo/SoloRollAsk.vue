<template>
  <!-- "The story stops and asks." You are told what to roll and with which bonus, never the number to beat. -->
  <section class="mx-auto mb-2 flex w-full max-w-176 flex-col gap-2 rounded-md border border-border bg-card px-3.5 py-3" aria-label="Your roll" data-testid="solo-roll-ask">
    <span class="text-eyebrow text-primary">Your roll</span>
    <div class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
      <h2 class="text-heading-sm font-bold text-foreground">{{ ask.label }}</h2>
      <span class="font-stat text-label-lg text-muted-foreground">{{ formula }}</span>
    </div>
    <ul v-if="shownReasons.length > 0" class="flex flex-col gap-0.5 text-caption text-muted-foreground" data-testid="solo-roll-reasons">
      <li v-for="reason in shownReasons" :key="reason">{{ reason }}</li>
    </ul>
    <p v-if="cancelled" class="text-caption text-muted-foreground" data-testid="solo-roll-cancelled">{{ cancelled }}</p>
    <!-- "Apply when known, offer otherwise": an effect that waits on a fact the table did not state is the player's to claim. -->
    <div v-if="offers.length > 0" class="flex flex-col gap-1" data-testid="solo-roll-offers">
      <AppCheckbox v-for="offer in offers" :key="offer.id" v-model="ticked" :value="offer.id" :label="offer.label" size="sm" :disabled="busy" />
    </div>

    <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
      <AppButton variant="primary" size="md" label="Roll it here" :disabled="blocked" @click="rollHere" />
      <span class="text-caption text-muted-foreground">or</span>
      <label class="flex items-center gap-2 text-caption text-muted-foreground">
        <span>I rolled a</span>
        <AppInput v-model.number="typed" type="number" size="md" class="w-16" aria-label="The face you rolled" :disabled="blocked" @keydown.enter.prevent="sendTyped" />
      </label>
      <AppButton variant="outline" size="md" label="Use my roll" :disabled="blocked || !typedOk" @click="sendTyped" />
    </div>

    <SegmentedControl v-model="chosen" :options="MODES" size="sm" :disabled="busy" />
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { nextRollMode, restorePickedMode, setNextRollMode, takePickedMode } from "@/composables/dice/useNextRollMode";
import { claimOneShots } from "@/composables/party/useNextRollEffects";
import type { RollPromptArgs } from "@/rules/rollPrompt";
import { parseBonusDice } from "@/lib/dice/bonusDice";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import { rollDie } from "@/lib/dice/dice";
import type { RollAnswer, RollAsk, RollMode, RollPick } from "@/aiTable/lib/soloTypes";
import type { RollOffer } from "@/lib/dice/diceRules";
import { explainModes, toRollMode } from "@/systems/dnd5e/dice/rollMode";
import { effectiveMode, facesToRoll, isFace, rollBody, rollBonusDice, type RollChoice } from "@/aiTable/lib/tableRoll";

const MODES = [
  { value: "normal", label: "Normal" },
  { value: "advantage", label: "Advantage" },
  { value: "disadvantage", label: "Disadvantage" },
] as const;

const { ask, bonus, modes = [], reasons = [], oneShots = [], offers = [], dice = [], floor = null, engineScored = false, busy = false } = defineProps<{
  ask: RollAsk;
  /** What the character adds, flat; null while it is not known yet, when nothing can be rolled. */
  bonus: number | null;
  /** Every source of advantage or disadvantage, undecided: decided here once, with the player's own pick and the offers they tick. */
  modes?: readonly RollMode[];
  /** Why the roll is what it is, one line each ("Disadvantage: Poisoned"). */
  reasons?: readonly string[];
  /** A DM's rulings for the next roll: shown as if they held, claimed on the server when the player rolls, and counted only if won. */
  oneShots?: RollPromptArgs["oneShots"];
  /** Effects the player may claim before rolling; a ticked one joins the modes, the bonus and the dice. */
  offers?: readonly RollOffer[];
  /** Bonus dice ("1d4"): rolled here and folded into the bonus sent, since the server scores `kept + bonus`. */
  dice?: readonly string[];
  /** A natural roll below this counts as this (Reliable Talent); sent with the roll, and the server totals it. */
  floor?: number | null;
  /**
   * The page's rules score this roll with every source themselves (the attack): a ticked offer's mode counts the dice and
   * its bonus and dice are only displayed, never rolled or added here, since the engine applies them once.
   */
  engineScored?: boolean;
  busy?: boolean;
}>();
// The answer the server takes, and what the player decided (their own pick, the offers ticked) for a roll the page scores
// with the rest of the fight (the attack), which composes every source once itself.
const emit = defineEmits<{ roll: [roll: RollAnswer, pick: RollPick] }>();

// The player's own pick is the one they set everywhere else (the sheet, the shell chip): this control reads and writes it, and a roll takes it.
const chosen = computed<RollMode>({
  get: () => toRollMode(nextRollMode.value),
  set: (value) => setNextRollMode(value),
});
const claiming = ref(false);
const typed = ref<number | null>(null);

const ticked = ref<string[]>([]);
// A new ask brings new offers: a tick belongs to the ask it was made on.
watch(() => offers.map((o) => o.id).join("|"), () => (ticked.value = []));
const claimed = computed(() => offers.filter((o) => ticked.value.includes(o.id)));
const allDice = computed(() => [...dice, ...claimed.value.flatMap((o) => (o.dice === undefined ? [] : [o.dice]))]);
const flat = computed(() => (bonus === null ? null : bonus + claimed.value.reduce((sum, o) => sum + (o.modifier === undefined ? 0 : o.modifier), 0)));

const blocked = computed(() => busy || claiming.value || flat.value === null);
// A ruling is shown as if it held (as the prompt does); a claim lost on the roll only takes it away.
const offerModes = computed(() => claimed.value.flatMap((o) => (o.mode === undefined ? [] : [toRollMode(o.mode)])));
const sources = computed<RollMode[]>(() => [...modes, ...offerModes.value, ...oneShots.map((o) => toRollMode(o.mode))]);
const shownReasons = computed(() => [...reasons, ...oneShots.map((o) => o.reason)]);
// Said when advantage and disadvantage meet, so a straight roll is not a mystery.
const cancelled = computed(() => {
  const all = [chosen.value, ...sources.value];
  return all.includes("advantage") && all.includes("disadvantage") ? explainModes(all) : "";
});
// The die a total uses is raised to the highest floor in play: the sheet's own and any a ticked offer brings.
const floorNow = computed(() => {
  const floors = [...(floor === null ? [] : [floor]), ...claimed.value.flatMap((o) => (o.floor === undefined ? [] : [o.floor]))];
  return floors.length === 0 ? null : Math.max(...floors);
});
const typedOk = computed(() => isFace(typed.value));
const formula = computed(() => {
  if (flat.value === null || flat.value === 0) return ["d20", ...allDice.value.map(termText)].join(" ");
  const part = flat.value > 0 ? `+ ${flat.value}` : `- ${-flat.value}`;
  return ["d20", part, ...allDice.value.map(termText)].join(" ");
});

function termText(term: string): string {
  return term.startsWith("-") ? `- ${term.slice(1)}` : `+ ${term.replace(/^\+/, "")}`;
}

/** The bonus to send: the flat part plus what the bonus dice rolled, or null when it cannot be worked out. */
function bonusToSend(): number | null {
  if (flat.value === null) return null;
  if (engineScored) return bonus;
  const rolledDice = rollBonusDice(allDice.value, rollDie);
  return rolledDice === null ? null : flat.value + rolledDice;
}

/**
 * Makes the roll in the order the rulings need: take the pick, claim the rulings on the server, and only then decide the mode from
 * the ones won and throw (or ask for) as many faces as that mode takes. A pick not used is given back.
 */
async function roll(throwFaces: (mode: RollMode) => RollChoice, typedFace: number | null = null): Promise<void> {
  if (blocked.value) return;
  // Everything that can refuse the roll is checked before the pick is taken or a ruling claimed, so a ruling is spent only by a roll
  // that is made: unreadable bonus dice, a bonus or floor out of range, a typed face that is no face. Thrown faces always fit their mode.
  if (!engineScored && parseBonusDice(allDice.value).unreadable.length > 0) return;
  const floored = floorNow.value;
  const sent = bonusToSend();
  if (sent === null || rollBody({ source: "table", face: typedFace ?? 1 }, "normal", sent, floored) === null) return;
  const accepted = claimed.value.map((o) => o.id);
  const standing = [...modes, ...offerModes.value];
  const picked = toRollMode(takePickedMode());
  claiming.value = true;
  try {
    const won = oneShots.length === 0 ? [] : await claimOneShots(oneShots);
    const decided = effectiveMode(picked, [...standing, ...won.map((o) => toRollMode(o.mode))]);
    const answer = rollBody(throwFaces(decided), decided, sent, floored);
    if (answer === null) throw new Error("A roll checked before its claim was refused after it");
    emit("roll", answer, { chosen: picked, accepted, won: won.map((o) => o.claim.effect) });
  } catch (error) {
    restorePickedMode(picked);
    throw error;
  } finally {
    claiming.value = false;
  }
}

const rollHere = () => roll((decided) => ({ source: "screen", faces: Array.from({ length: facesToRoll(decided) }, () => rollDie(20)) }));

const sendTyped = () => {
  const face = typed.value;
  return face === null ? undefined : roll(() => ({ source: "table", face }), face);
};
</script>
