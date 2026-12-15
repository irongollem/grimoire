<template>
  <AppButton v-if="link" variant="link" size="inline" :label="`Open ${link.name} →`" :to="link.to" />
</template>

<script setup lang="ts">
/** The way to the creature, item or NPC a rolled entry names (#1449), on the result and on every roll inside it. */
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { askRecordRoute } from "@/composables/ask/askRecordRoute";
import { useEntryPictures } from "@/composables/tableQuestions/useEntryPictures";
import { entryIdOf } from "@/lib/itemRef";
import { entryRefKey } from "@/lib/tableQuestions/options";
import type { EntryRef } from "@/types/tableQuestion.types";

const { entryRef } = defineProps<{ entryRef: EntryRef }>();

const pictures = useEntryPictures(() => [entryRef], { npcs: true });
const link = computed(() => {
  const picture = pictures.value.get(entryRefKey(entryRef));
  if (!picture) return null;
  const to = askRecordRoute({ type: entryRef.kind, id: entryRef.kind === "item" ? entryIdOf(entryRef.id) : entryRef.id });
  return to === null ? null : { name: picture.name, to };
});
</script>
