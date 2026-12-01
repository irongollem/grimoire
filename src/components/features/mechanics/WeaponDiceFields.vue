<template>
  <div class="flex flex-col gap-3">
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <MechField label="Applies to">
        <AppSelect :model-value="rule.applies_to" tone="card" size="body" weight="normal" block @update:model-value="emit('update:rule', { ...rule, applies_to: $event })">
          <option v-for="t in RIDER_TARGETS" :key="t" :value="t">{{ RIDER_TARGET_LABELS[t] }}</option>
        </AppSelect>
      </MechField>
      <MechField label="Damage dice it covers">
        <AppSelect :model-value="rule.which" tone="card" size="body" weight="normal" block @update:model-value="emit('update:rule', { ...rule, which: $event })">
          <option value="weapon">The weapon's own dice</option>
          <option value="all">Every damage die of the roll</option>
        </AppSelect>
      </MechField>
    </div>
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <MechField label="Reroll once when a die lands on" hint="This number or lower, like 2 for Reroll 1s and 2s. The new roll stands. Empty for no reroll.">
        <AppInput :model-value="rule.reroll_up_to ?? ''" type="number" tone="card" size="body" min="1" @update:model-value="setNumber('reroll_up_to', String($event))" />
      </MechField>
      <MechField label="Count a lower die as" hint="A die that lands below this counts as this, like 3 for treating 1s and 2s as 3. Empty for none.">
        <AppInput :model-value="rule.treat_below_as ?? ''" type="number" tone="card" size="body" min="1" @update:model-value="setNumber('treat_below_as', String($event))" />
      </MechField>
    </div>
  </div>
</template>

<script setup lang="ts">
import AppInput from "@/components/common/controls/AppInput.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import { RIDER_TARGETS, type WeaponDiceRule } from "@/rules/features/mechanics.types";
import { RIDER_TARGET_LABELS } from "./mechanicsDraft";
import MechField from "./MechField.vue";

/** One rule about the weapon's damage dice: which attacks, whose dice, and the reroll or floor (Great Weapon Fighting). */
const { rule } = defineProps<{ rule: WeaponDiceRule }>();
const emit = defineEmits<{ "update:rule": [value: WeaponDiceRule] }>();

function setNumber(key: "reroll_up_to" | "treat_below_as", value: string) {
  const { [key]: _old, ...rest } = rule;
  const n = Number(value);
  emit("update:rule", value.trim() === "" || !Number.isInteger(n) || n < 1 ? rest : { ...rest, [key]: n });
}
</script>
