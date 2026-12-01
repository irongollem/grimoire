<template>
  <ArrivalCards v-if="cards.length > 0" :items="cards" @dismiss="emit('dismiss', cards.map((c) => c.key))" @open="markOpened" />
</template>

<script setup lang="ts">
/** The cards with what they need to be named (#1299): loaded by the host only once something has arrived. */
import ArrivalCards from "@/components/moments/cards/ArrivalCards.vue";
import { useArrivalCards, type ArrivalCardItem } from "@/composables/player/useArrivalCards";
import type { UnreadRow } from "@/composables/player/useMyUnread";
import { useMarkRead } from "@/composables/player/useReadItems";

const { rows } = defineProps<{ rows: readonly UnreadRow[] }>();
const emit = defineEmits<{ dismiss: [keys: string[]] }>();
const cards = useArrivalCards(() => rows);
const { mutate: markRead } = useMarkRead();

function markOpened(item: ArrivalCardItem) {
  markRead({ entityType: item.kind, entityId: item.entityId });
}
</script>
