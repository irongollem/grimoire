<template>
  <div class="flex flex-col gap-3">
    <MechField label="Class">
      <AppSelect :model-value="className" tone="card" size="body" weight="normal" block @update:model-value="pickClass(String($event))">
        <option value="">Choose a class</option>
        <option v-for="name in names" :key="name" :value="name">{{ name }}</option>
      </AppSelect>
    </MechField>
    <MechField label="Feature it replaces">
      <AppSelect :model-value="replaces" tone="card" size="body" weight="normal" block :disabled="className === ''" @update:model-value="emit('update:replaces', String($event))">
        <option value="">Choose a feature</option>
        <option v-for="f in options" :key="f.key" :value="f.key">{{ f.label }} (level {{ f.level }})</option>
      </AppSelect>
    </MechField>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import { useAllFeatures } from "@/composables/rules/useFeatures";
import { useAllCustomClasses, useAllSystemClasses } from "@/composables/rules/useCustomClasses";
import type { RulesetKey } from "@/types/ruleset.types";
import MechField from "./MechField.vue";
import { classHoldingKey, classNames, replaceableFeatures, type ClassTable } from "./replaceable";

/**
 * Which feature an optional feature replaces (#1286): the class first, then one
 * of that class's features of the same edition. The value is the feature's
 * `conceptual_key`, what `class_choices.feature_swaps` is keyed by.
 */
const { replaces, ruleset } = defineProps<{ replaces: string; ruleset: RulesetKey }>();
const emit = defineEmits<{ "update:replaces": [value: string] }>();

const { data: systemClasses } = useAllSystemClasses();
const { data: customClasses } = useAllCustomClasses();
const { data: features } = useAllFeatures();

const classes = computed<ClassTable[]>(() => [...(systemClasses.value ?? []), ...(customClasses.value ?? [])]);
const names = computed(() => classNames(classes.value, ruleset));

// The class the DM has chosen; until they choose, the class that holds the stored key.
const chosen = ref<string | null>(null);
const className = computed(() => chosen.value ?? (replaces === "" ? "" : classHoldingKey(classes.value, replaces, features.value ?? [], ruleset) ?? ""));
const options = computed(() => (className.value === "" ? [] : replaceableFeatures(classes.value, className.value, features.value ?? [], ruleset)));

function pickClass(name: string) {
  chosen.value = name;
  if (replaces !== "" && !options.value.some((f) => f.key === replaces)) emit("update:replaces", "");
}
</script>
