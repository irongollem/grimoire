<template>
  <div class="flex flex-col gap-3">
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <MechField label="Shown on the damage roll as">
        <AppInput :model-value="rider.label" tone="card" size="body" placeholder="Sneak Attack, Rage…" @update:model-value="emit('update:rider', { ...rider, label: String($event) })" />
      </MechField>
      <MechField label="Added to">
        <AppSelect :model-value="rider.applies_to" tone="card" size="body" weight="normal" block @update:model-value="emit('update:rider', { ...rider, applies_to: $event })">
          <option v-for="t in RIDER_TARGETS" :key="t" :value="t">{{ TARGET_LABELS[t] }}</option>
        </AppSelect>
      </MechField>
    </div>

    <MechField label="Extra damage">
      <AppSelect :model-value="rider.dice.kind" tone="card" size="body" weight="normal" block @update:model-value="setDiceKind($event)">
        <option v-for="k in RIDER_DICE_KINDS" :key="k.value" :value="k.value">{{ k.label }}</option>
      </AppSelect>
    </MechField>
    <MechField v-if="rider.dice.kind === 'fixed'" label="Roll or number" hint="Like 1d6, 2d8 or +2.">
      <AppInput :model-value="rider.dice.expression" tone="card" size="body" placeholder="1d6" @update:model-value="emit('update:rider', { ...rider, dice: { kind: 'fixed', expression: String($event) } })" />
    </MechField>
    <div v-else-if="rider.dice.kind === 'flat'" class="flex flex-col gap-3">
      <fieldset class="flex flex-col gap-2">
        <legend class="block text-eyebrow text-muted-foreground mb-1.5">Added to the damage</legend>
        <div class="flex flex-wrap gap-x-4 gap-y-2">
          <AppCheckbox
            v-for="a in ABILITY_KEYS"
            :key="a"
            :model-value="flatHas({ kind: 'ability', ability: a })"
            :label="`${ABILITY_LABELS[a]} modifier`"
            label-role="caption"
            @update:model-value="setFlatAdd({ kind: 'ability', ability: a }, $event)"
          />
          <AppCheckbox :model-value="flatHas({ kind: 'proficiency' })" label="Proficiency bonus" label-role="caption" @update:model-value="setFlatAdd({ kind: 'proficiency' }, $event)" />
          <AppCheckbox :model-value="flatHas({ kind: 'class_level' })" label="Class level" label-role="caption" @update:model-value="setFlatAdd({ kind: 'class_level' }, $event)" />
        </div>
      </fieldset>
      <MechField label="Never less than" hint="A floor, like +1 for a Charisma modifier (minimum +1). Never doubled on a critical hit.">
        <AppInput :model-value="rider.dice.min ?? ''" type="number" tone="card" size="body" min="0" @update:model-value="setFlatMin(String($event))" />
      </MechField>
    </div>
    <div v-else-if="rider.dice.kind === 'slot'" class="grid grid-cols-2 sm:grid-cols-4 gap-2">
      <MechField label="At base level">
        <AppInput :model-value="rider.dice.base" tone="card" size="body" @update:model-value="setSlot({ base: String($event) })" />
      </MechField>
      <MechField label="Base slot level">
        <AppInput :model-value="rider.dice.base_level" type="number" tone="card" size="body" min="1" max="9" @update:model-value="setSlot({ base_level: Number($event) })" />
      </MechField>
      <MechField label="Per level above">
        <AppInput :model-value="rider.dice.per_level" tone="card" size="body" @update:model-value="setSlot({ per_level: String($event) })" />
      </MechField>
      <MechField label="Most dice">
        <AppInput :model-value="rider.dice.max_dice" type="number" tone="card" size="body" min="1" @update:model-value="setSlot({ max_dice: Number($event) })" />
      </MechField>
    </div>
    <p v-else class="text-caption text-muted-foreground">Uses the value from this feature's level table.</p>

    <MechField label="Damage type" hint="Leave empty for the weapon's own type.">
      <AppInput :model-value="rider.damage_type ?? ''" tone="card" size="body" placeholder="radiant" @update:model-value="setDamageType(String($event))" />
    </MechField>

    <div class="flex flex-col gap-2">
      <AppCheckbox :model-value="rider.once_per_turn" label="Once per turn" label-role="caption" @update:model-value="emit('update:rider', { ...rider, once_per_turn: $event })" />
      <AppCheckbox
        v-if="toggleKey"
        :model-value="rider.requires_toggle === toggleKey"
        :label="`Only while ${toggleLabel || 'the toggle'} is on`"
        label-role="caption"
        @update:model-value="setRequiresToggle($event)"
      />
    </div>

    <MechField label="Only when the target is" hint="Creature types separated by commas, like fiend, undead. Empty for any creature.">
      <AppInput :model-value="(rider.against ?? []).join(', ')" tone="card" size="body" placeholder="fiend, undead" @update:model-value="setAgainst(String($event))" />
    </MechField>
    <MechField label="Added together with" hint="The shown name of another extra damage of this feature: this one is added only where that one is.">
      <AppInput :model-value="rider.with ?? ''" tone="card" size="body" placeholder="Divine Smite" @update:model-value="setWith(String($event))" />
    </MechField>
    <AppCheckbox
      :model-value="rider.auto === true"
      label="Applies by itself"
      label-role="caption"
      @update:model-value="setAuto($event)"
    />
    <p class="text-caption text-muted-foreground -mt-2">For a fight the app runs: only when the rule says it always happens.</p>
    <AppCheckbox
      :model-value="rider.needs === 'advantage_or_adjacent_ally'"
      label="Only with advantage, or an enemy of the target within 5 feet of it"
      label-role="caption"
      @update:model-value="setNeeds($event)"
    />

    <MechField label="What adding it spends">
      <AppSelect :model-value="costKind" tone="card" size="body" weight="normal" block @update:model-value="setCostKind($event)">
        <option value="free">Nothing</option>
        <option value="uses">Uses from a pool</option>
        <option value="spell_slot">A spell slot</option>
      </AppSelect>
    </MechField>
    <MechField v-if="rider.cost?.kind === 'spell_slot'" label="The spell it casts" hint="A spell id, so a free cast of that spell can pay for it. Empty when it is not a spell.">
      <AppInput :model-value="rider.cost.spell ?? ''" tone="card" size="body" @update:model-value="setCostSpell(String($event))" />
    </MechField>
    <UsesCostFields
      v-if="rider.cost?.kind === 'uses'"
      :cost="{ key: rider.cost.key, amount: rider.cost.amount }"
      @update:cost="setUsesCost($event)"
    />
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import { RIDER_TARGETS, type DamageRider, type EffectAdd, type RiderDice, type RiderTarget, type UsesCost } from "@/rules/features/mechanics.types";
import { ABILITY_KEYS, ABILITY_LABELS } from "@/types/card.types";
import { RIDER_DICE_KINDS, riderDiceOfKind, toggleFlatAdd, withFlatMin } from "./mechanicsDraft";
import MechField from "./MechField.vue";
import UsesCostFields from "./UsesCostFields.vue";

const { rider, toggleKey = null, toggleLabel = "" } = defineProps<{
  rider: DamageRider;
  /** The key of this feature's toggle, when it has one: a rider can wait on it. */
  toggleKey?: string | null;
  toggleLabel?: string;
}>();
const emit = defineEmits<{ "update:rider": [value: DamageRider] }>();

const TARGET_LABELS: Record<RiderTarget, string> = {
  weapon: "Any weapon attack",
  melee_weapon: "A melee weapon attack",
  melee_strength: "A melee attack using Strength",
  finesse_or_ranged: "A finesse or ranged weapon attack",
  unarmed: "An unarmed strike",
  spell: "A spell",
};

type CostKind = "free" | "uses" | "spell_slot";
const costKind = computed<CostKind>(() => rider.cost?.kind ?? "free");

function setDiceKind(kind: RiderDice["kind"]) {
  if (kind !== rider.dice.kind) emit("update:rider", { ...rider, dice: riderDiceOfKind(kind) });
}

function setSlot(patch: Partial<Extract<RiderDice, { kind: "slot" }>>) {
  if (rider.dice.kind !== "slot") return;
  emit("update:rider", { ...rider, dice: { ...rider.dice, ...patch } });
}

function flatHas(add: EffectAdd): boolean {
  if (rider.dice.kind !== "flat") return false;
  return rider.dice.add.some((a) => a.kind === add.kind && (a.kind !== "ability" || (add.kind === "ability" && a.ability === add.ability)));
}

function setFlatAdd(add: EffectAdd, on: boolean) {
  if (rider.dice.kind !== "flat") return;
  emit("update:rider", { ...rider, dice: toggleFlatAdd(rider.dice, add, on) });
}

function setFlatMin(value: string) {
  if (rider.dice.kind !== "flat") return;
  emit("update:rider", { ...rider, dice: withFlatMin(rider.dice, value) });
}

function setDamageType(value: string) {
  const { damage_type: _type, ...rest } = rider;
  emit("update:rider", value.trim() === "" ? rest : { ...rest, damage_type: value });
}

function setAgainst(value: string) {
  const { against: _against, ...rest } = rider;
  const types = value.split(",").map((t) => t.trim().toLowerCase()).filter((t) => t !== "");
  emit("update:rider", types.length === 0 ? rest : { ...rest, against: types });
}

function setWith(value: string) {
  const { with: _with, ...rest } = rider;
  emit("update:rider", value.trim() === "" ? rest : { ...rest, with: value.trim() });
}

function setAuto(on: boolean) {
  const { auto: _auto, ...rest } = rider;
  emit("update:rider", on ? { ...rest, auto: true } : rest);
}

function setNeeds(on: boolean) {
  const { needs: _needs, ...rest } = rider;
  emit("update:rider", on ? { ...rest, needs: "advantage_or_adjacent_ally" } : rest);
}

function setRequiresToggle(on: boolean) {
  const { requires_toggle: _toggle, ...rest } = rider;
  emit("update:rider", on && toggleKey ? { ...rest, requires_toggle: toggleKey } : rest);
}

function setCostKind(kind: CostKind) {
  const { cost: _cost, ...rest } = rider;
  if (kind === "free") emit("update:rider", rest);
  else if (kind === "spell_slot") emit("update:rider", { ...rest, cost: { kind: "spell_slot" } });
  else emit("update:rider", { ...rest, cost: { kind: "uses", key: "", amount: 1 } });
}

function setCostSpell(value: string) {
  const spell = value.trim();
  emit("update:rider", { ...rider, cost: spell === "" ? { kind: "spell_slot" } : { kind: "spell_slot", spell } });
}

function setUsesCost(cost: UsesCost | undefined) {
  const { cost: _cost, ...rest } = rider;
  emit("update:rider", cost ? { ...rest, cost: { kind: "uses", ...cost } } : rest);
}
</script>
