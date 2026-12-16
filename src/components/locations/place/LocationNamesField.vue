<template>
  <div class="flex items-start gap-2" data-testid="location-names-field">
    <span class="text-label-lg font-semibold text-muted-foreground shrink-0 w-16 flex items-center gap-1 pt-1.5">
      <IconUserRound class="h-3.5 w-3.5" />Names
    </span>
    <div class="flex-1 min-w-0 flex flex-col gap-1">
      <NameCulturePicker :model-value="modelValue" :null-label="inheritLabel" aria-label="Names" @update:model-value="emit('update:modelValue', $event)" />
      <p class="text-caption text-muted-foreground">NPCs and names made for {{ placeName }} start here. Places inside it inherit it.</p>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * A place's Names field (#1449, design frame 04): the culture NPCs and names made for this place start from. Left
 * blank it inherits the nearest ancestor's, else the automatic pick by species, biome and era.
 */
import { computed } from "vue";
import NameCulturePicker from "@/components/names/NameCulturePicker.vue";
import { useNameCultures } from "@/composables/names/useNameCultures";
import { IconUserRound } from "@/lib/icons";
import { inheritedPin } from "@/lib/names/inherited";

const { modelValue, parentId, places, name } = defineProps<{
  modelValue: string | null;
  /** The parent the form currently holds, which may not be saved yet. */
  parentId: string | null;
  places: readonly { id: string; name: string; parent_id: string | null; name_culture_id?: string | null }[];
  /** This place's name, as typed. */
  name: string;
}>();
const emit = defineEmits<{ "update:modelValue": [value: string | null] }>();

const cultures = useNameCultures();
const placeName = computed(() => name.trim() || "this place");

const inheritLabel = computed(() => {
  const byId = new Map(places.map((p) => [p.id, { ...p, name_culture_id: p.name_culture_id ?? null }]));
  const found = inheritedPin(parentId, byId);
  if (found === null) return "Inherit (Automatic: by species, biome and era)";
  const culture = cultures.cultureById(found.cultureId);
  return `Inherit (${culture?.name ?? "(missing culture)"}, from ${found.from})`;
});
</script>
