<template>
  <div class="flex flex-col gap-4">
    <PlaceNookPicture v-if="hasPicture" :place="location" class="rounded-lg" @lightbox="emit('lightbox', $event)" />
    <p v-if="location.player_summary" class="whitespace-pre-line text-body text-foreground">{{ location.player_summary }}</p>
    <section v-if="hasDescription" class="flex flex-col gap-1.5">
      <h3 class="text-body font-semibold text-foreground">Description</h3>
      <RichTextViewer :content="location.description" />
    </section>
    <div v-if="hasNotes" ref="notes">
      <PlayerNotesWidget entity-type="location" :entity-id="location.id" placeholder="Notes about this place…" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { useTemplateRef } from "vue";
import PlaceNookPicture from "@/components/bookNook/PlaceNookPicture.vue";
import RichTextViewer from "@/components/common/richtext/RichTextViewer.vue";
import PlayerNotesWidget from "@/components/player/PlayerNotesWidget.vue";
import type { Location } from "@/types/location.types";

defineProps<{ location: Location; hasPicture: boolean; hasDescription: boolean; hasNotes: boolean }>();
const emit = defineEmits<{ lightbox: [src: string] }>();

const notes = useTemplateRef<HTMLElement>("notes");
defineExpose({ showNotes: () => notes.value?.scrollIntoView?.({ block: "nearest" }) });
</script>
