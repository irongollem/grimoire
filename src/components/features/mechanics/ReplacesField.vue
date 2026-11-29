<template>
  <div class="flex flex-col gap-3">
    <MechField label="Class">
      <AppSelect :model-value="className" tone="card" size="body" weight="normal" block @update:model-value="pickClass(String($event))">
        <option value="">Choose a class</option>
        <option v-for="name in classOptions" :key="name" :value="name">{{ name }}</option>
      </AppSelect>
    </MechField>
    <MechField label="Feature it replaces">
      <AppSelect :model-value="replaces" tone="card" size="body" weight="normal" block :disabled="className === '' && replaces === ''" @update:model-value="pickFeature(String($event))">
        <option value="">Choose a feature</option>
        <option v-for="f in featureOptions" :key="f.key" :value="f.key">{{ f.label }}</option>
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
 * of that class's features of the same edition. The feature is stored as its
 * `conceptual_key` and the class beside it, because a key such as
 * `fighting-style` exists on several classes. A stored value always shows, even
 * when its class or feature is not among the options (still loading, renamed,
 * other edition); it is cleared only when the DM picks another feature or removes it.
 */
const { replaces, replacesClass, ruleset } = defineProps<{ replaces: string; replacesClass?: string; ruleset: RulesetKey }>();
const emit = defineEmits<{ update: [value: { replaces: string; replaces_class: string }] }>();

const { data: systemClasses } = useAllSystemClasses();
const { data: customClasses } = useAllCustomClasses();
const { data: features } = useAllFeatures();

const loaded = computed(() => systemClasses.value !== undefined && customClasses.value !== undefined && features.value !== undefined);
const classes = computed<ClassTable[]>(() => [...(systemClasses.value ?? []), ...(customClasses.value ?? [])]);
const names = computed(() => classNames(classes.value, ruleset));

// The class the DM has chosen; until they choose, the stored one, else the class that holds the stored key.
const chosen = ref<string | null>(null);
const className = computed(() => {
  if (chosen.value !== null) return chosen.value;
  if (replacesClass !== undefined) return replacesClass;
  return replaces === "" ? "" : (classHoldingKey(classes.value, replaces, features.value ?? [], ruleset) ?? "");
});
const classOptions = computed(() => (className.value === "" || names.value.includes(className.value) ? names.value : [...names.value, className.value]));
const options = computed(() => (className.value === "" ? [] : replaceableFeatures(classes.value, className.value, features.value ?? [], ruleset)));
const featureOptions = computed(() => {
  const listed = options.value.map((f) => ({ key: f.key, label: `${f.label} (level ${f.level})` }));
  if (replaces === "" || options.value.some((f) => f.key === replaces)) return listed;
  // Not judged while the tables load; once they have, say it is not in this class.
  return [...listed, { key: replaces, label: loaded.value ? `${replaces} (not found in this class)` : replaces }];
});

function pickClass(name: string) {
  chosen.value = name;
  // The stored feature stays: it is replaced only when the DM picks another one.
  emit("update", { replaces, replaces_class: name });
}

function pickFeature(key: string) {
  emit("update", { replaces: key, replaces_class: className.value });
}
</script>
