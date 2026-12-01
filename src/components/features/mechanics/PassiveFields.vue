<template>
  <div class="flex flex-col gap-3">
    <MechField label="What it does" :hint="spec.hint">
      <AppSelect :model-value="effect.kind" tone="card" size="body" weight="normal" block @update:model-value="setKind($event)">
        <option v-for="o in PASSIVE_KIND_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
      </AppSelect>
    </MechField>

    <template v-for="f in fields" :key="f.key">
      <MechField v-if="f.type === 'select'" :label="f.label" :hint="f.hint">
        <AppSelect :model-value="text(f.key)" tone="card" size="body" weight="normal" block @update:model-value="setField(f.key, blankToUndefined($event))">
          <option v-if="f.optional" value="">Not set</option>
          <option v-for="o in f.options" :key="o.value" :value="o.value">{{ o.label }}</option>
        </AppSelect>
      </MechField>

      <MechField v-else-if="f.type === 'number'" :label="f.label" :hint="f.hint">
        <AppInput :model-value="text(f.key)" type="number" :step="f.decimal === true ? 'any' : '1'" tone="card" size="body" :min="f.min" :max="f.max" @update:model-value="setField(f.key, f.decimal === true ? numberOrUndefined($event) : wholeNumberOrUndefined($event))" />
      </MechField>

      <MechField v-else-if="f.type === 'text'" :label="f.label" :hint="f.hint">
        <AppInput :model-value="text(f.key)" tone="card" size="body" :placeholder="f.placeholder" @update:model-value="setField(f.key, f.optional ? blankToUndefined($event) : String($event))" />
      </MechField>

      <MechField v-else-if="f.type === 'strings'" :label="f.label" :hint="f.hint">
        <PassiveStrings :names="list(f.key)" :placeholder="f.placeholder" @update:names="setField(f.key, $event)" />
      </MechField>

      <AppCheckbox v-else-if="f.type === 'boolean'" :model-value="rec[f.key] === true" :label="f.label" label-role="caption" @update:model-value="setField(f.key, $event)" />

      <fieldset v-else-if="f.type === 'checks'" class="flex flex-col gap-2">
        <legend class="block text-eyebrow text-muted-foreground mb-1.5">{{ f.label }}</legend>
        <AppCheckbox
          v-for="o in f.options"
          :key="o.value"
          :model-value="list(f.key).includes(o.value)"
          :label="o.label"
          label-role="caption"
          @update:model-value="setField(f.key, toggleInList(list(f.key), o.value, $event, f.options.map((x) => x.value)))"
        />
      </fieldset>

      <fieldset v-else-if="f.type === 'amounts'" class="flex flex-col gap-2">
        <legend class="block text-eyebrow text-muted-foreground mb-1.5">{{ f.label }}</legend>
        <PassiveAmounts :amounts="amounts(f.key)" @update:amounts="setField(f.key, $event)" />
      </fieldset>

      <fieldset v-else-if="f.type === 'by_level'" class="flex flex-col gap-2">
        <legend class="block text-eyebrow text-muted-foreground mb-1.5">{{ f.label }}</legend>
        <ByLevelTable :model-value="stringsFromNumbers(byLevel(f.key))" numeric value-label="Attacks" @update:model-value="setField(f.key, numbersFromStrings($event))" />
      </fieldset>

      <fieldset v-else-if="f.type === 'test'" class="flex flex-col gap-2">
        <legend class="block text-eyebrow text-muted-foreground mb-1.5">{{ f.label }}</legend>
        <PassiveTestFields :test="rec[f.key] as D20Test" @update:test="setField(f.key, $event)" />
      </fieldset>

      <fieldset v-else-if="f.type === 'effects'" class="flex flex-col gap-2">
        <legend class="block text-eyebrow text-muted-foreground mb-1.5">{{ f.label }}</legend>
        <ListEditor :items="effects(f.key)" item-label="Effect" add-label="Add an effect" @add="setField(f.key, [...effects(f.key), newPassive('d20_mode')])" @remove="(i) => setField(f.key, effects(f.key).filter((_, j) => j !== i))">
          <template #default="{ item, index }">
            <PassiveFields :effect="item" @update:effect="(p) => setField(f.key, effects(f.key).map((x, j) => (j === index ? p : x)))" />
          </template>
        </ListEditor>
      </fieldset>
    </template>

    <MechField v-if="spec.side" label="Applies to">
      <AppSelect :model-value="effect.side ?? 'by'" tone="card" size="body" weight="normal" block @update:model-value="emit('update:effect', withPassiveField(effect, 'side', $event === 'by' ? undefined : $event))">
        <option v-for="o in SIDE_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
      </AppSelect>
    </MechField>

    <PassiveWhenFields :when="effect.when" :item="item" @update:when="(key, value) => emit('update:effect', withWhen(effect, key, value))" />
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import type { Amount, D20Test, PassiveEffect, PassiveEffectKind } from "@/systems/dnd5e/engine/effects.types";
import { numbersFromStrings, stringsFromNumbers } from "./byLevelRows";
import ByLevelTable from "./ByLevelTable.vue";
import ListEditor from "./ListEditor.vue";
import MechField from "./MechField.vue";
import PassiveAmounts from "./PassiveAmounts.vue";
import PassiveStrings from "./PassiveStrings.vue";
import PassiveTestFields from "./PassiveTestFields.vue";
import PassiveWhenFields from "./PassiveWhenFields.vue";
import { blankToUndefined, newPassive, numberOrUndefined, PASSIVE_KIND_OPTIONS, PASSIVE_KIND_SPECS, passiveOfKind, SIDE_OPTIONS, toggleInList, wholeNumberOrUndefined, withPassiveField, withWhen } from "./passiveKinds";
// Recursive: a prompted save holds the effects of a failure. Imported explicitly although Vue would resolve the
// self-reference, because crossArtifactInvariants.test.ts holds every component in a template to a real import.
import PassiveFields from "./PassiveFields.vue";

/**
 * One passive effect as fields (#911). The fields of a kind come from `PASSIVE_KIND_SPECS`, so this component knows
 * nothing about any one kind: a new kind in the registry shows up here by itself.
 */
const { effect, item = false } = defineProps<{
  effect: PassiveEffect;
  /** An item effect: its `when` can also ask for attunement and say it works without being worn. */
  item?: boolean;
}>();
const emit = defineEmits<{ "update:effect": [value: PassiveEffect] }>();

type Rec = Record<string, unknown>;
const rec = computed(() => effect as unknown as Rec);
const spec = computed(() => PASSIVE_KIND_SPECS[effect.kind]);
const fields = computed(() => spec.value.fields.filter((f) => f.showIf === undefined || f.showIf(rec.value)));

const text = (key: string): string => {
  const value = rec.value[key];
  return value === undefined || value === null ? "" : String(value);
};
const list = (key: string): string[] => (Array.isArray(rec.value[key]) ? (rec.value[key] as string[]) : []);
const amounts = (key: string): Amount[] => (Array.isArray(rec.value[key]) ? (rec.value[key] as Amount[]) : []);
const effects = (key: string): PassiveEffect[] => (Array.isArray(rec.value[key]) ? (rec.value[key] as PassiveEffect[]) : []);
const byLevel = (key: string): Record<string, number> => (rec.value[key] as Record<string, number> | undefined) ?? {};


function setField(key: string, value: unknown) {
  emit("update:effect", withPassiveField(effect, key, value));
}

function setKind(kind: PassiveEffectKind) {
  if (kind !== effect.kind) emit("update:effect", passiveOfKind(kind, effect));
}
</script>
