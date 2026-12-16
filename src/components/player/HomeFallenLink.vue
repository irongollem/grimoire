<template>
  <p v-if="visible" class="flex flex-wrap items-center gap-x-2">
    <AppButton variant="link" size="sm" class="pointer-coarse:min-h-11" label="Hall of the Fallen" :to="{ name: 'play-fallen' }" />
    <span v-if="count !== null" class="text-caption text-muted-foreground">
      {{ count }} {{ count === 1 ? "character" : "characters" }} remembered
    </span>
  </p>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useMyMournerRows, useWallMemorials } from "@/composables/memorials/useMemorials";
import { hiddenFromMe, onTheWall } from "@/lib/memorials/wall";

/** Home's way into the Hall of the Fallen (#1437 y6), once someone is on the viewer's wall. */
const { data: wall, isError: wallFailed } = useWallMemorials();
const { data: mourners, isError: mournersFailed } = useMyMournerRows();

// The same names the Hall shows this viewer. Null while unread.
const count = computed(() => {
  const memorials = wall.value?.memorials;
  const mine = mourners.value;
  if (!memorials || !mine) return null;
  const byMemorial = new Map(mine.map((r) => [r.memorial_id, r]));
  return onTheWall(memorials).filter((m) => !hiddenFromMe(m, byMemorial.get(m.id))).length;
});

// A failed read is not an empty wall: keep the way in, without a number. The Hall says what went wrong.
const visible = computed(() =>
  count.value === null ? wallFailed.value || mournersFailed.value : count.value > 0,
);
</script>
