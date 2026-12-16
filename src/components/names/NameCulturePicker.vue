<template>
  <AppSelect
    :model-value="modelValue ?? ''"
    :aria-label="ariaLabel"
    tone="card"
    size="body"
    block
    data-testid="name-culture-picker"
    @update:model-value="emit('update:modelValue', $event === '' ? null : String($event))"
  >
    <!-- A pinned culture still on its way is what the select shows, not the null label (which would claim the pin is gone). -->
    <option v-if="loading" :value="modelValue">Loading…</option>
    <option value="">{{ nullLabel }}</option>
    <option v-if="missing && modelValue !== null" :value="modelValue">(missing culture)</option>
    <optgroup v-for="group in cultures.groups.value" :key="group.label" :label="group.label">
      <option v-for="c in group.cultures" :key="c.id" :value="c.id">{{ c.name }}</option>
    </optgroup>
  </AppSelect>
</template>

<script setup lang="ts">
/**
 * The pick of a name culture for a place or a faction (#1449, design frame 04): the null choice first (what the place
 * inherits, or "Automatic"), the campaign's own cultures under "Yours", then each switched-on book's under its title.
 * A pinned culture that is no longer there (the book was switched off, the table deleted) is shown as "(missing
 * culture)" so the pin can be seen and reset. `modelValue` is a campaign roll table's uuid, a library table's id, or
 * null.
 */
import { computed } from "vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import { useNameCultures } from "@/composables/names/useNameCultures";

const { modelValue, nullLabel, ariaLabel = "Names" } = defineProps<{
  modelValue: string | null;
  /** What the empty choice reads as: "Inherit (Coastal, from Saltmere)", "Automatic". */
  nullLabel: string;
  ariaLabel?: string;
}>();
const emit = defineEmits<{ "update:modelValue": [value: string | null] }>();

const cultures = useNameCultures();
/** Only once both lists are in: a culture still on its way is not a missing one. */
/** A pin is set and the lists are not in yet. */
const loading = computed(() => modelValue !== null && !cultures.loaded.value);
const missing = computed(() => modelValue !== null && cultures.loaded.value && cultures.cultureById(modelValue) === null);
</script>
