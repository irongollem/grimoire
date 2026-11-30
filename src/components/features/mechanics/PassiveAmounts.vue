<template>
  <ListEditor :items="amounts" item-label="Amount" add-label="Add an amount" @add="emit('update:amounts', [...amounts, amountOfKind('flat')])" @remove="(i) => emit('update:amounts', amounts.filter((_, j) => j !== i))">
    <template #default="{ item, index }">
      <div class="flex flex-col gap-3">
        <MechField label="Kind">
          <AppSelect :model-value="item.kind" tone="card" size="body" weight="normal" block @update:model-value="setKind(index, item, $event)">
            <option v-for="o in AMOUNT_KIND_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
          </AppSelect>
        </MechField>
        <MechField v-if="item.kind === 'flat'" label="Number">
          <AppInput :model-value="item.value" type="number" tone="card" size="body" @update:model-value="setAt(index, { kind: 'flat', value: Number($event) })" />
        </MechField>
        <MechField v-else-if="item.kind === 'ability'" label="Ability">
          <AppSelect :model-value="item.ability" tone="card" size="body" weight="normal" block @update:model-value="setAt(index, { kind: 'ability', ability: $event })">
            <option v-for="a in ABILITY_KEYS" :key="a" :value="a">{{ ABILITY_LABELS[a] }}</option>
          </AppSelect>
        </MechField>
        <MechField v-else-if="item.kind === 'proficiency'" label="How much of it">
          <AppSelect :model-value="String(item.multiplier ?? 1)" tone="card" size="body" weight="normal" block @update:model-value="setAt(index, multiplierAmount($event))">
            <option value="1">All of it</option>
            <option value="0.5">Half, rounded down</option>
            <option value="2">Double</option>
          </AppSelect>
        </MechField>
        <div v-else-if="item.kind === 'level'" class="grid grid-cols-2 gap-2">
          <MechField label="Level of">
            <AppSelect :model-value="item.of" tone="card" size="body" weight="normal" block @update:model-value="setAt(index, { ...item, of: $event })">
              <option value="character">The character</option>
              <option value="class">The class that grants it</option>
            </AppSelect>
          </MechField>
          <MechField label="Per level">
            <AppInput :model-value="item.per ?? 1" type="number" tone="card" size="body" @update:model-value="setAt(index, { ...item, per: Number($event) })" />
          </MechField>
        </div>
        <ByLevelTable
          v-else-if="item.kind === 'by_level'"
          :model-value="stringsFromNumbers(item.values)"
          numeric
          value-label="Value"
          @update:model-value="setAt(index, { kind: 'by_level', values: numbersFromStrings($event) })"
        />
        <p v-else class="text-caption text-muted-foreground">Read from the custom rule that grants this effect.</p>
      </div>
    </template>
  </ListEditor>
</template>

<script setup lang="ts">
import AppInput from "@/components/common/controls/AppInput.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import type { Amount } from "@/systems/dnd5e/engine/effects.types";
import { ABILITY_KEYS, ABILITY_LABELS } from "@/types/card.types";
import { numbersFromStrings, stringsFromNumbers } from "./byLevelRows";
import ByLevelTable from "./ByLevelTable.vue";
import ListEditor from "./ListEditor.vue";
import MechField from "./MechField.vue";
import { AMOUNT_KIND_OPTIONS, amountOfKind } from "./passiveKinds";

/** A list of amounts, summed by the engine: a row per amount, each of one kind. */
const { amounts } = defineProps<{ amounts: Amount[] }>();
const emit = defineEmits<{ "update:amounts": [value: Amount[]] }>();

function setAt(index: number, amount: Amount) {
  emit("update:amounts", amounts.map((a, i) => (i === index ? amount : a)));
}

function setKind(index: number, current: Amount, kind: Amount["kind"]) {
  if (kind !== current.kind) setAt(index, amountOfKind(kind));
}

/** 1 is the default and is not stored. */
function multiplierAmount(value: string): Amount {
  return value === "0.5" ? { kind: "proficiency", multiplier: 0.5 } : value === "2" ? { kind: "proficiency", multiplier: 2 } : { kind: "proficiency" };
}
</script>
