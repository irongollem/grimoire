<template>
  <div class="flex flex-col gap-3">
    <div>
      <p class="mb-1 text-label-lg font-semibold text-muted-foreground">Description</p>
      <RichTextEditor
        :model-value="description"
        placeholder="Scene-setting notes, terrain, objectives…"
        size="md"
        @update:model-value="$emit('update:description', $event)"
      />
    </div>
    <div>
      <p class="mb-1 text-label-lg font-semibold text-muted-foreground">Location</p>
      <EntityCombobox
        :model-value="locationId ?? ''"
        :options="allLocations ?? []"
        placeholder="No location"
        @update:model-value="$emit('update:locationId', $event || null)"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import RichTextEditor from "@/components/common/richtext/RichTextEditor.vue";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";

const {
  description,
  locationId = null,
  allLocations = null,
} = defineProps<{
  description: string;
  locationId?: string | null;
  allLocations?: { id: string; name: string }[] | null;
}>();

defineEmits<{
  "update:description": [value: string];
  "update:locationId": [value: string | null];
}>();
</script>
