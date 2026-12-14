<template>
  <div class="flow">
    <RunnerResolveTargets
      v-model="selected"
      :attacker="attacker"
      :candidates="candidates"
      :multiple="false"
      :detail="(c) => `AC ${resolution.armorClassFor(c) ?? '?'}`"
      :disabled="locked"
      label="Target"
    />

    <div class="flow-options">
      <SegmentedControl
        v-if="attack.delivery === 'melee_or_ranged'"
        v-model="delivery"
        :options="DELIVERIES"
        size="md"
        :disabled="locked"
      />
      <AppCheckbox
        v-if="placed === null"
        :model-value="within"
        label="Within 5 ft"
        :disabled="locked"
        @update:model-value="manualWithin = $event"
      />
      <AppCheckbox v-model="magical" label="Magical" :disabled="appliedResult !== null || riderApplied" />
    </div>

    <div v-if="!outcome && offers.length > 0" class="flow-offers" data-testid="attack-offers">
      <AppCheckbox
        v-for="o in offers"
        :key="o.id"
        :model-value="ticked.has(o.id)"
        :label="o.label"
        @update:model-value="tick(o.id, $event)"
      />
    </div>

    <p v-if="modeText" class="flow-mode" :class="modeClass" data-testid="attack-mode">{{ modeText }}</p>

    <AppButton
      v-if="!outcome"
      variant="tinted"
      tone="primary"
      emphasis="solid"
      size="md"
      block
      :label="`Roll attack ${signed(attack.bonus)}`"
      :disabled="!target || rolling"
      data-testid="roll-attack"
      @click="roll"
    />

    <template v-else>
      <RunnerHiddenTag v-if="rolledHidden" class="self-start" />
      <RunnerAttackOutcome :outcome="outcome" :locked="appliedResult !== null || riderApplied" @choose="choose" />

      <template v-if="outcome.hit === true">
        <template v-if="attack.hit.length === 0">
          <p v-if="!riderSave" class="flow-note">This attack deals no damage of its own. Its effect is in the text above.</p>
        </template>
        <template v-else>
          <AppButton
            v-if="!amounts"
            variant="tinted"
            tone="danger"
            size="md"
            block
            :label="`Roll damage${outcome.critical ? ' (critical)' : ''}`"
            :disabled="rolling"
            data-testid="roll-damage"
            @click="rollDamage"
          />
          <template v-else>
            <RunnerDamageAmounts v-model="amounts" :preview="preview" :disabled="appliedResult !== null" />
            <AppButton
              v-if="!appliedResult"
              variant="tinted"
              tone="primary"
              emphasis="solid"
              size="md"
              block
              :label="`Apply to ${outcome.target.name}`"
              data-testid="apply-damage"
              @click="apply"
            />
          </template>
        </template>
      </template>

      <RunnerAppliedLine
        v-if="appliedResult"
        :name="appliedResult.target.name"
        :damage="appliedResult"
        :concentration="concentration"
        :can-roll-concentration="canRollConcentration"
        @roll-concentration="rollConcentration"
      />

      <section v-if="riderSave && riderTarget && (appliedResult || attack.hit.length === 0)" class="flow-then" data-testid="rider-save">
        <p class="flow-then-head">Then {{ riderSummary }}</p>
        <template v-if="!riderSkipped">
          <p v-if="riderProse" class="flow-gate" data-testid="rider-prose">{{ riderProse }}</p>
          <RunnerSaveFlow
            :attacker="attacker"
            :entry="entry"
            :save="riderSave"
            :resolution="resolution"
            :silent="silent"
            :target="riderTarget"
            :magical="magical"
            @first-roll="riderRolled = true"
            @applied="riderApplied = true"
          />
          <AppButton
            v-if="!riderRolled && !riderApplied"
            variant="ghost"
            size="sm"
            label="Skip this save"
            data-testid="skip-rider-save"
            @click="riderSkipped = true"
          />
        </template>
        <p v-else class="flow-note">Save skipped.</p>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import RunnerAppliedLine from "@/components/encounters/RunnerAppliedLine.vue";
import RunnerAttackOutcome, { type AttackChoice } from "@/components/encounters/RunnerAttackOutcome.vue";
import RunnerHiddenTag from "@/components/encounters/RunnerHiddenTag.vue";
import RunnerDamageAmounts from "@/components/encounters/RunnerDamageAmounts.vue";
import RunnerResolveTargets from "@/components/encounters/RunnerResolveTargets.vue";
import RunnerSaveFlow from "@/components/encounters/RunnerSaveFlow.vue";
import {
  signed,
  toDamageAmounts,
  toEditable,
  type ActionResolution,
  type EditableAmount,
} from "@/components/encounters/runnerResolve";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import type {
  AttackOutcome,
  ConcentrationCheck,
  DamageApplied,
} from "@/composables/encounters/useActionResolution";
import type { RollMode } from "@/systems/dnd5e/dice/rollMode";
import { targetCandidates } from "@/lib/encounters/actionTargeting";
import { withinFiveFeet } from "@/rules/fight/targeting";
import { rangedFactsFor } from "@/composables/encounters/rangedFacts";
import { describeStructure } from "@/lib/statBlock/describeStructure";
import { attackRollMode } from "@/rules/combat/attackRoll";
import { modeLine } from "@/composables/encounters/runnerD20";
import { rollPromptArgs } from "@/rules/rollPrompt";
import { sourceKey } from "@/systems/dnd5e/engine/compose";
import type { Sourced } from "@/systems/dnd5e/engine/effects.types";
import { reasonLabels } from "@/systems/dnd5e/engine/reasons";
import { applyDefenses } from "@/rules/combat/typedDamage";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { RunCombatant } from "@/types/encounter.types";
import type { AttackStructure, StatBlockEntry } from "@/types/statBlock.types";

const { attacker, entry, attack, resolution, dmMode, silent } = defineProps<{
  attacker: RunCombatant;
  entry: StatBlockEntry;
  attack: AttackStructure;
  resolution: ActionResolution;
  dmMode: RollMode;
  silent: boolean;
}>();

const emit = defineEmits<{ "first-roll": [] }>();

const DELIVERIES = [
  { value: "melee", label: "Melee" },
  { value: "ranged", label: "Ranged" },
] as const;

const store = useEncounterRunStore();
const { ruleset } = useTableRuleset();

const candidates = computed(() => targetCandidates(attacker, store.combatants));
const first = candidates.value[0];
const selected = ref<string[]>(first ? [first.instance_id] : []);
const target = computed(() => candidates.value.find((c) => c.instance_id === selected.value[0]) ?? null);

// Distance: the map answers when both are placed; otherwise the DM does.
const placed = computed(() => (target.value ? withinFiveFeet(attacker, target.value) : null));
const manualWithin = ref<boolean | null>(null);
const delivery = ref<"melee" | "ranged">(attack.delivery === "ranged" ? "ranged" : "melee");
const effectiveDelivery = computed<"melee" | "ranged">(() =>
  attack.delivery === "melee_or_ranged" ? delivery.value : attack.delivery,
);
const within = computed(() => placed.value ?? manualWithin.value ?? effectiveDelivery.value === "melee");

// A weapon's own magic starts it ticked (a +1 sword's damage is magical, PHB 2014 ch. 9 "Damage Resistance"); the DM may still untick it.
const magical = ref(attack.weapon?.magical === true);

// PHB 2014 ch. 9 "Ranged Attacks in Close Combat" and "Long Range": worked out from the map, so the DM does not have to remember them.
const rangedFacts = computed(() =>
  target.value
    ? rangedFactsFor({
        attacker: store.combatants.find((c) => c.instance_id === attacker.instance_id) ?? attacker,
        target: target.value,
        combatants: store.combatants,
        factions: store.factions,
        attack,
        delivery: effectiveDelivery.value,
        occluders: store.occluders,
      })
    : null,
);

// The attacker as the fight holds it now: a held reference goes stale the moment a condition changes.
const liveAttacker = computed(() => store.combatants.find((c) => c.instance_id === attacker.instance_id) ?? attacker);

/** The attack's facts as the engine reads them, shared by the question with and without the offers the DM accepted. */
function attackQuestion(accepted?: readonly Sourced[]) {
  return {
    attacker: attackerCreature.value,
    target: { ...resolution.creatureFor(target.value!), conditions: target.value!.conditions },
    delivery: effectiveDelivery.value,
    withinFiveFeet: within.value,
    ...rangedFacts.value,
    ruleset: ruleset.value,
    dmMode,
    ...(accepted === undefined ? {} : { accepted }),
  };
}
const attackerCreature = computed(() => ({ ...resolution.creatureFor(attacker), conditions: liveAttacker.value.conditions }));

// What the roll would take if the DM says it applies (an effect that waits on a fact the fight does not state), asked before any is
// accepted, since an accepted offer is no longer an offer.
const asked = computed(() => (target.value ? attackRollMode(attackQuestion()) : null));
const offers = computed(() => (asked.value ? rollPromptArgs(asked.value, attackerCreature.value).offers : []));
const ticked = ref<ReadonlySet<string>>(new Set());
const accepted = computed(() => (asked.value ? asked.value.offers.filter((o) => ticked.value.has(sourceKey(o))) : []));
function tick(id: string, on: boolean) {
  const next = new Set(ticked.value);
  if (on) next.add(id);
  else next.delete(id);
  ticked.value = next;
}
// A tick belongs to the target and attack it was made for.
watch([() => target.value?.instance_id, () => entry.name, effectiveDelivery], () => {
  ticked.value = new Set();
});

const preRollAnswer = computed(() => (target.value ? attackRollMode(attackQuestion(accepted.value)) : null));

/** The roll as it stands before it is made, in the words the outcome later uses. */
const preRoll = computed(() => (preRollAnswer.value ? { mode: preRollAnswer.value.mode, reasons: reasonLabels(preRollAnswer.value.reasons, preRollAnswer.value.mode) } : null));

const outcome = ref<AttackOutcome | null>(null);
const amounts = ref<EditableAmount[] | null>(null);
const appliedResult = ref<DamageApplied | null>(null);
const concentration = ref<ConcentrationCheck | null>(null);
/** Whether the attack roll was made hidden: remembered at the roll, so the chip changing later never rewrites it. */
const rolledHidden = ref(false);
const rolling = ref(false);
const locked = computed(() => outcome.value !== null);

const modeText = computed(() => {
  const m = outcome.value ?? preRoll.value;
  if (!m || m.mode === "normal") return null;
  return modeLine(m.mode, m.reasons);
});
const modeClass = computed(() => {
  const mode = (outcome.value ?? preRoll.value)?.mode;
  return mode === "advantage" ? "text-tone-success" : "text-tone-caution";
});

async function roll() {
  const t = target.value;
  if (!t || rolling.value) return;
  rolling.value = true;
  const hiddenNow = silent;
  try {
    const result = await resolution.resolveAttack({
      attacker,
      entry,
      target: t,
      dmMode,
      withinFiveFeet: within.value,
      ...rangedFacts.value,
      ...(attack.delivery === "melee_or_ranged" ? { delivery: delivery.value } : {}),
      accepted: accepted.value,
      silent: hiddenNow,
    });
    // A cancelled prompt leaves the panel where it was.
    if (!result) return;
    outcome.value = result;
    rolledHidden.value = hiddenNow;
    emit("first-roll");
  } finally {
    rolling.value = false;
  }
}

function choose(choice: AttackChoice) {
  if (!outcome.value) return;
  outcome.value = resolution.overrideAttack(outcome.value, { hit: choice !== "miss", critical: choice === "crit" });
  // The rolled dice depend on the critical, so a changed ruling rolls again.
  amounts.value = null;
}

async function rollDamage() {
  const o = outcome.value;
  if (!o || !o.damageParts || rolling.value) return;
  rolling.value = true;
  try {
    const rolled = await resolution.rollDamage({
      parts: o.damageParts,
      critical: o.critical,
      label: `${entry.name} damage vs ${o.target.name}`,
      senderName: attacker.name,
      silent,
    });
    if (rolled) amounts.value = toEditable(rolled);
  } finally {
    rolling.value = false;
  }
}

const preview = computed(() => {
  const o = outcome.value;
  if (!o || !amounts.value) return null;
  return applyDefenses({
    parts: toDamageAmounts(amounts.value),
    defenses: resolution.defensesFor(o.target),
    properties: magical.value ? ["magical"] : [],
  });
});

function apply() {
  const o = outcome.value;
  if (!o || !amounts.value || appliedResult.value) return;
  appliedResult.value = resolution.applyDamage({
    target: o.target,
    parts: toDamageAmounts(amounts.value),
    defenses: resolution.defensesFor(o.target),
    magical: magical.value,
    critical: o.critical,
  });
}

/**
 * The save a hit forces ("...must succeed on a DC 10 Constitution saving throw or
 * be paralyzed", #1050). It follows the damage, or the hit itself when the attack
 * deals none, and only the creature that was hit makes it.
 */
const riderSave = computed(() => (outcome.value?.hit === true ? entry.structured.save : undefined));
const riderTarget = computed(() => {
  const hit = outcome.value?.target;
  return hit ? (store.combatants.find((c) => c.instance_id === hit.instance_id) ?? hit) : undefined;
});
const riderApplied = ref(false);
const riderRolled = ref(false);
const riderSkipped = ref(false);
/**
 * The sentence that forces the save, shown beside it: prose gates ("if the target is a
 * creature other than an elf or undead", "the target and each creature within 10 feet")
 * are not encoded, so the DM reads them here and skips a save that does not apply.
 */
const riderProse = computed(() => {
  const sentences = entry.description.replace(/<[^>]+>/g, " ").split(/(?<=[.!?])\s+/);
  return sentences.find((t) => /saving throw/i.test(t))?.trim() ?? null;
});
const riderSummary = computed(() =>
  riderSave.value ? describeStructure({ kind: "save", save: riderSave.value, source: "parsed" }).summary : null,
);

const canRollConcentration = computed(() =>
  appliedResult.value ? resolution.saveBonusFor(appliedResult.value.target, "con") !== null : false,
);

async function rollConcentration() {
  const applied = appliedResult.value;
  if (!applied) return;
  const check = await resolution.rollConcentration({ target: applied.target, damage: applied.total, silent });
  if (check) concentration.value = check;
}
</script>

<style scoped>
@reference "@/assets/main.css";

.flow {
  @apply flex flex-col gap-2;
}

.flow-options {
  @apply flex flex-wrap items-center gap-x-4 gap-y-1;
}

.flow-offers {
  @apply flex flex-col gap-1;
}

.flow-mode {
  @apply text-caption font-semibold;
}

.flow-note {
  @apply text-caption text-muted-foreground italic;
}

.flow-then {
  @apply flex flex-col gap-2 border-t border-border pt-2;
}

.flow-gate {
  @apply text-caption text-muted-foreground italic;
}

.flow-then-head {
  @apply text-body font-semibold text-foreground;
}
</style>
