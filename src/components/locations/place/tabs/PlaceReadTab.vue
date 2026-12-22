<template>
  <!-- "Read" (design 13, frame 24): what the place is, what has happened to it, and the DM's own note. -->
  <div :key="location.id" class="flex flex-col gap-4">
    <section v-if="hasDescription" class="flex flex-col gap-1.5">
      <h3 class="text-body font-semibold text-foreground">Description</h3>
      <RichTextViewer :content="location.description" />
    </section>
    <section v-if="location.player_summary" class="flex flex-col gap-1.5">
      <h3 class="text-body font-semibold text-foreground">What players read</h3>
      <p class="whitespace-pre-line text-body text-foreground">{{ location.player_summary }}</p>
    </section>
    <!-- "Progress", not "Site State": any place can be explored, cleared or looted (#787). -->
    <section class="flex flex-col gap-1.5">
      <h3 class="text-body font-semibold text-foreground">Progress</h3>
      <LocationStateControls :location-id="location.id" />
    </section>
    <DmNoteBox :id="location.id" type="location" :label="location.name" />
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import RichTextViewer from "@/components/common/richtext/RichTextViewer.vue";
import LocationStateControls from "@/components/locations/place/LocationStateControls.vue";
import DmNoteBox from "@/components/notes/DmNoteBox.vue";
import { extractTiptapText } from "@/lib/utils";
import type { Location } from "@/types/location.types";

const { location } = defineProps<{ location: Location }>();
const hasDescription = computed(() => extractTiptapText(location.description, 1).length > 0);
</script>
