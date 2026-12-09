<template>
  <div class="flex h-full min-h-0 flex-col">
    <ScriptoriumReader
      class="min-h-0 flex-1"
      :book="shown"
      :chapters="shown.chapters"
      :chapter="shown.chapter"
      :loading="isFetching"
      audience="player"
      @select-chapter="chapterId = $event"
    />
    <HandoutAiLabels v-if="shown.chapter" :srcs="pictureUrls" class="shrink-0 py-2" />
  </div>
</template>

<script setup lang="ts">
/**
 * A presented handout, read in the Scriptorium reader (#1299). It opens on the copy the screen held when the DM
 * presented it, and turning to another chapter asks `get_player_handout` as the handout page does; an answer of
 * nothing (the DM took it back since) leaves the page on screen, because what was shown stays until it is closed.
 */
import { computed, ref, shallowRef, watch } from "vue";
import HandoutAiLabels from "@/scriptorium/public/components/HandoutAiLabels.vue";
import ScriptoriumReader from "@/scriptorium/public/components/ScriptoriumReader.vue";
import { usePlayerHandout } from "@/scriptorium/public/composables/usePlayerHandouts";
import { chapterPictureUrls } from "@/scriptorium/public/lib/chapterPictureUrls";
import type { PlayerHandout } from "@/scriptorium/public/types";

const { handout } = defineProps<{ handout: PlayerHandout }>();

const chapterId = ref<string | null>(null);
const shown = shallowRef<PlayerHandout>(handout);
const { data, isFetching } = usePlayerHandout(() => handout.id, chapterId);

watch(
  () => handout,
  (next) => {
    shown.value = next;
    chapterId.value = null;
  },
);
watch(data, (answer) => {
  if (answer) shown.value = answer;
});

const pictureUrls = computed(() => (shown.value.chapter ? chapterPictureUrls(shown.value.chapter.content, shown.value.chapter.art) : []));
</script>
