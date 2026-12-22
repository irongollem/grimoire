<template>
  <div class="flex flex-col gap-2">
    <PlayerNoticeBoardPreview v-for="b in boards" :key="b.id" :board="b" :is-new="isNew(b.id)" />
  </div>
</template>

<script setup lang="ts">
import PlayerNoticeBoardPreview from "@/components/player/noticeBoard/PlayerNoticeBoardPreview.vue";
import { useIsUnread } from "@/composables/player/useMyUnread";
import type { PlayerNoticeBoard } from "@/types/noticeBoard.types";

defineProps<{ boards: PlayerNoticeBoard[] }>();
const isNew = useIsUnread("notice_board");
</script>
