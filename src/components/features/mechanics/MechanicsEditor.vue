<template>
  <div class="flex flex-col gap-4">
    <ul v-if="errors.length > 0" role="alert" class="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-body text-destructive list-disc list-inside">
      <li v-for="e in errors" :key="e">{{ e }}</li>
    </ul>

    <MechField label="How it is used">
      <AppSelect :model-value="mechanics.activation ?? ''" tone="card" size="body" weight="normal" block @update:model-value="setActivation($event)">
        <option v-for="o in ACTIVATION_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
      </AppSelect>
    </MechField>

    <MechSection v-if="mechanics.spends" title="Using it spends" @remove="set('spends', undefined)">
      <UsesCostFields :cost="mechanics.spends" @update:cost="set('spends', $event)" />
    </MechSection>

    <MechSection v-if="mechanics.uses" title="Uses" hint="How many times it can be used, and when they come back." @remove="set('uses', undefined)">
      <UsesEditor :uses="mechanics.uses" @update:uses="set('uses', $event)" />
    </MechSection>

    <MechSection v-if="mechanics.scaling" title="Level table" hint="A value the class table prints, like Sneak Attack 3d6 or Rage Damage +2." @remove="set('scaling', undefined)">
      <MechField label="Column heading">
        <AppInput :model-value="mechanics.scaling.label" tone="card" size="body" placeholder="Sneak Attack" @update:model-value="set('scaling', { ...mechanics.scaling, label: String($event) })" />
      </MechField>
      <ByLevelTable :model-value="mechanics.scaling.values" value-label="Value, like 3d6" @update:model-value="set('scaling', { ...mechanics.scaling, values: $event })" />
      <AppCheckbox
        :model-value="mechanics.scaling.use === 'unarmed_die'"
        label="It is the die your bare hands deal (Martial Arts)"
        label-role="caption"
        @update:model-value="setUnarmedDie($event)"
      />
    </MechSection>

    <MechSection v-if="mechanics.toggle" title="Switch on and off" hint="A state the player turns on, like Rage." @remove="set('toggle', undefined)">
      <ToggleFields :toggle="mechanics.toggle" @update:toggle="set('toggle', $event)" />
    </MechSection>

    <MechSection v-if="mechanics.riders" title="Extra damage" hint="Offered as a checkbox on the damage roll; the player ticks it when it applies." :removable="false">
      <ListEditor
        :items="mechanics.riders"
        item-label="Extra damage"
        add-label="Add another damage rider"
        @add="set('riders', [...mechanics.riders, newRider()])"
        @remove="(i) => set('riders', mechanics.riders?.filter((_, j) => j !== i))"
      >
        <template #default="{ item, index }">
          <RiderFields
            :rider="item"
            :toggle-key="mechanics.toggle?.key || null"
            :toggle-label="mechanics.toggle?.label"
            @update:rider="(r) => set('riders', mechanics.riders?.map((x, j) => (j === index ? r : x)))"
          />
        </template>
      </ListEditor>
    </MechSection>

    <MechSection v-if="mechanics.weapon_dice" title="Weapon damage dice" hint="What the feature does to the dice a weapon deals: reroll low dice, or count them as higher (Great Weapon Fighting)." :removable="false">
      <ListEditor
        :items="mechanics.weapon_dice"
        item-label="Damage dice rule"
        add-label="Add another damage dice rule"
        @add="set('weapon_dice', [...mechanics.weapon_dice, newWeaponDice()])"
        @remove="(i) => set('weapon_dice', mechanics.weapon_dice?.filter((_, j) => j !== i))"
      >
        <template #default="{ item, index }">
          <WeaponDiceFields :rule="item" @update:rule="(r) => set('weapon_dice', mechanics.weapon_dice?.map((x, j) => (j === index ? r : x)))" />
        </template>
      </ListEditor>
    </MechSection>

    <MechSection v-if="mechanics.effect" title="Rolls" hint="What the sheet rolls when the feature is used: an attack, a saving throw it forces, damage or healing." @remove="set('effect', undefined)">
      <EffectFields :effect="mechanics.effect" :feat="feat" @update:effect="set('effect', $event)" />
    </MechSection>

    <MechSection v-if="mechanics.actions" title="Things it lets you do" hint="Each is listed under the action it takes, like Cunning Action's Dash." :removable="false">
      <ListEditor
        :items="mechanics.actions"
        item-label="Action"
        add-label="Add another"
        @add="set('actions', [...mechanics.actions, newSubAction()])"
        @remove="(i) => set('actions', mechanics.actions?.filter((_, j) => j !== i))"
      >
        <template #default="{ item, index }">
          <SubActionFields :action="item" :feat="feat" @update:action="(a) => set('actions', mechanics.actions?.map((x, j) => (j === index ? a : x)))" />
        </template>
      </ListEditor>
    </MechSection>

    <MechSection v-if="mechanics.choices" title="Choices at level-up" hint="What the player is asked to pick when they gain this feature." :removable="false">
      <ListEditor
        :items="mechanics.choices"
        item-label="Choice"
        add-label="Add another choice"
        @add="set('choices', [...mechanics.choices, newChoice()])"
        @remove="(i) => set('choices', mechanics.choices?.filter((_, j) => j !== i))"
      >
        <template #default="{ item, index }">
          <ChoiceFields :choice="item" @update:choice="(c) => set('choices', mechanics.choices?.map((x, j) => (j === index ? c : x)))" />
        </template>
      </ListEditor>
    </MechSection>

    <MechSection v-if="mechanics.passive" title="Always in effect" hint="What the feature does to a number just by being held: advantage, a bonus, an AC formula, a sense, a resistance." :removable="false">
      <PassiveListEditor :effects="mechanics.passive" @update:effects="set('passive', $event)" />
    </MechSection>

    <MechSection v-if="mechanics.grants && hasProficiencies" title="Proficiencies granted" hint="Given outright when the feature is gained, with no choice." @remove="removeProficiencies">
      <GrantsFields :grants="mechanics.grants" @update:grants="set('grants', $event)" />
    </MechSection>

    <MechSection v-if="mechanics.grants?.spells" title="Spells granted" remove-label="Remove spell grants" @remove="removeSpellGrants">
      <GrantedSpellsFields :grants="mechanics.grants.spells" :ruleset="ruleset" @update:grants="set('grants', { ...mechanics.grants, spells: $event })" />
    </MechSection>

    <MechSection v-if="mechanics.replaces !== undefined" title="Replaces" hint="An optional feature a 2014 table can take instead of another of the same class." @remove="clearReplaces">
      <ReplacesField
        v-if="ruleset === '2014'"
        :replaces="mechanics.replaces"
        :replaces-class="mechanics.replaces_class"
        :ruleset="ruleset"
        @update="setReplaces"
      />
      <p v-else class="text-body">
        {{ mechanics.replaces_class }} {{ mechanics.replaces }}
        <span class="text-muted-foreground">(only a 2014 feature can replace another; remove this to clear it)</span>
      </p>
    </MechSection>

    <MechSection v-if="mechanics.option_of" title="Artificer infusion" hint="Listed as an infusion an Artificer can learn through Infuse Item, from the artificer level below." @remove="set('option_of', undefined)">
      <MechField label="From artificer level">
        <AppInput :model-value="mechanics.option_of.min_level" type="number" tone="card" size="body" min="1" max="20" @update:model-value="setInfusionLevel(String($event))" />
      </MechField>
    </MechSection>

    <div v-if="addable.length > 0" class="flex flex-wrap gap-2">
      <AppButton v-for="a in addable" :key="a.label" variant="outline" size="sm" :icon="IconAdd" icon-size="xs" :label="a.label" @click="a.add()" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { IconAdd } from "@/lib/icons";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import type { Activation, FeatureMechanics } from "@/rules/features/mechanics.types";
import type { RulesetKey } from "@/types/ruleset.types";
import {
  ACTIVATION_OPTIONS,
  newChoice,
  newEffect,
  newGrants,
  newRider,
  newWeaponDice,
  newSubAction,
  newToggle,
  newUses,
  tidyMechanics,
  withPart,
} from "./mechanicsDraft";
import ByLevelTable from "./ByLevelTable.vue";
import ChoiceFields from "./ChoiceFields.vue";
import EffectFields from "./EffectFields.vue";
import GrantedSpellsFields from "./GrantedSpellsFields.vue";
import GrantsFields from "./GrantsFields.vue";
import ListEditor from "./ListEditor.vue";
import PassiveListEditor from "./PassiveListEditor.vue";
import { newPassive } from "./passiveKinds";
import MechField from "./MechField.vue";
import MechSection from "./MechSection.vue";
import ReplacesField from "./ReplacesField.vue";
import RiderFields from "./RiderFields.vue";
import WeaponDiceFields from "./WeaponDiceFields.vue";
import SubActionFields from "./SubActionFields.vue";
import ToggleFields from "./ToggleFields.vue";
import UsesCostFields from "./UsesCostFields.vue";
import UsesEditor from "./UsesEditor.vue";

/**
 * Every part of `FeatureMechanics` as fields (#976). A part shows once it is
 * added, so a plain passive feature is one select and a row of "Add…" buttons.
 * `errors` are `parseMechanics`' messages, computed by the owner of the draft.
 * `canReplace` is false for a feat: only a class feature can be an optional swap (#1286).
 * `feat` offers a roll the ability the feat raised, which only a feat has.
 */
const { mechanics, ruleset, errors = [], canReplace = true, feat = false } = defineProps<{ mechanics: FeatureMechanics; ruleset?: RulesetKey; errors?: readonly string[]; canReplace?: boolean; feat?: boolean }>();
const emit = defineEmits<{ "update:mechanics": [value: FeatureMechanics] }>();

const hasProficiencies = computed(() => {
  const grants = mechanics.grants;
  return grants && (grants.skills !== undefined || grants.tools !== undefined || grants.languages !== undefined);
});

function setReplaces(value: { replaces: string; replaces_class: string }) {
  const next = { ...mechanics, replaces: value.replaces };
  if (value.replaces_class === "") delete next.replaces_class;
  else next.replaces_class = value.replaces_class;
  emit("update:mechanics", tidyMechanics(next));
}

function clearReplaces() {
  const next = { ...mechanics };
  delete next.replaces;
  delete next.replaces_class;
  emit("update:mechanics", tidyMechanics(next));
}

/** The level an infusion is offered from; a blank or nonsense entry keeps the last good level. */
function setInfusionLevel(raw: string) {
  const level = Number(raw);
  if (!Number.isInteger(level) || level < 1 || level > 20) return;
  set("option_of", { set: "artificer_infusion", min_level: level });
}

function setUnarmedDie(on: boolean) {
  if (!mechanics.scaling) return;
  const { use: _use, ...rest } = mechanics.scaling;
  set("scaling", on ? { ...rest, use: "unarmed_die" } : rest);
}

function set<K extends keyof FeatureMechanics>(key: K, value: FeatureMechanics[K] | undefined) {
  const next = withPart(mechanics, key, value);
  const tidy = tidyMechanics(next);
  // Empty grants lists keep their section open until the owner saves the draft.
  if (next.grants) tidy.grants = next.grants;
  emit("update:mechanics", tidy);
}

function removeProficiencies() {
  const spells = mechanics.grants?.spells;
  set("grants", spells?.length ? { spells } : undefined);
}

function removeSpellGrants() {
  const { spells: _spells, ...proficiencies } = mechanics.grants ?? {};
  set("grants", hasProficiencies.value ? proficiencies : undefined);
}

function setActivation(value: Activation | "") {
  set("activation", value === "" ? undefined : value);
}

const addable = computed(() => {
  const out: Array<{ label: string; add: () => void }> = [];
  if (!mechanics.uses) out.push({ label: "Add uses", add: () => set("uses", newUses()) });
  if (!mechanics.spends) out.push({ label: "Spends uses from a pool", add: () => set("spends", { key: "", amount: 1 }) });
  if (!mechanics.scaling) out.push({ label: "Add a level table", add: () => set("scaling", { label: "", values: { "1": "" } }) });
  if (!mechanics.toggle) out.push({ label: "Add a toggle", add: () => set("toggle", newToggle()) });
  if (!mechanics.riders) out.push({ label: "Add a damage rider", add: () => set("riders", [newRider()]) });
  if (!mechanics.weapon_dice) out.push({ label: "Add a weapon damage dice rule", add: () => set("weapon_dice", [newWeaponDice()]) });
  if (!mechanics.effect) out.push({ label: "Add a roll", add: () => set("effect", newEffect()) });
  if (!mechanics.actions) out.push({ label: "Add actions it allows", add: () => set("actions", [newSubAction()]) });
  if (!mechanics.passive) out.push({ label: "Add an effect that is always on", add: () => set("passive", [newPassive("d20_mode")]) });
  if (!mechanics.choices) out.push({ label: "Add a choice", add: () => set("choices", [newChoice()]) });
  if (!hasProficiencies.value) out.push({ label: "Proficiencies granted", add: () => set("grants", { ...mechanics.grants, ...newGrants() }) });
  if (!mechanics.grants?.spells) out.push({ label: "Spells granted", add: () => set("grants", { ...mechanics.grants, spells: [] }) });
  if (canReplace && ruleset === "2014" && mechanics.replaces === undefined) out.push({ label: "Replaces another feature", add: () => set("replaces", "") });
  // A homebrew infusion is a class feature like any other; a feat is never one.
  if (canReplace && !mechanics.option_of) out.push({ label: "Make it an Artificer infusion", add: () => set("option_of", { set: "artificer_infusion", min_level: 2 }) });
  return out;
});
</script>
