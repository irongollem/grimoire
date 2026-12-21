<template>
  <DungeonCraftEntityGrid
    :items="boards"
    :is-loading="boardsLoading"
    v-model:search="noticeBoardsSearch"
    :shown="filteredBoards"
    :item-key="boardKey"
    list-key="notice-boards"
    :search-placeholder="inCard ? 'Search boards' : 'Search notice boards…'"
    :columns="inCard ? 2 : undefined"
    no-match-text="No notice boards match your filter."
    empty-icon="Pin"
    empty-title="No notice boards yet"
    empty-description="A notice board is where you pin quests as notes, wanted posters and sealed letters, and your players take them down at the table."
    empty-action-label="New Notice Board"
    :ledger="BOARD_LEDGER"
    @empty-action="router.push('/notice-boards/new')"
  >
    <template #filters>
      <AppButton
        v-if="locationsUi.noticeBoardsHasActiveFilters"
        variant="subtle"
        size="body"
        label="Clear"
        @click="locationsUi.resetNoticeBoardsFilters()"
      />
      <!-- In the places card (design 13, frame 26) there is no page header to hold the layout switch. -->
      <ListLayoutToggle v-if="inCard" v-model="layout" />
    </template>
    <template #card="{ item: board }">
      <!--
        Low art (#1179, frame 02): the live board preview goes (pins can carry
        pictures) and the card is the art-free one, with the pin count and its state.
      -->
      <EntityGridCard
        v-if="lowArt"
        :to="`/notice-boards/${board.id}`"
        :title="board.name"
        :plate="false"
        eyebrow="Notice board"
      >
        <template #body>
          <p class="text-caption text-muted-foreground">{{ captionOf(board) }}</p>
        </template>
        <template #foot>
          <NoticeBoardStateChip v-if="board.is_revealed" :state="isPresenting(board.id) ? 'presenting' : 'shown'" />
        </template>
      </EntityGridCard>
      <RouterLink
        v-else
        :to="`/notice-boards/${board.id}`"
        class="flex h-full flex-col gap-2 rounded-lg border border-border bg-card p-2 transition-colors hover:border-primary/50"
      >
        <!-- The board itself, small. Inert: the pins are buttons, and a link must not hold buttons. -->
        <div class="pointer-events-none overflow-hidden rounded-md" inert aria-hidden="true" data-board-preview>
          <NoticeBoardSurface :surface="board.surface" :scatter="board.scatter">
            <NoticeBoardPin v-for="face in previewFaces(board.id)" :key="face.id" :face="face" />
          </NoticeBoardSurface>
        </div>
        <div class="flex items-start justify-between gap-2 px-1">
          <h3 class="text-heading-sm font-bold leading-tight text-foreground">{{ board.name }}</h3>
        </div>
        <div class="flex flex-wrap items-center gap-1.5 px-1 pb-1">
          <span class="text-caption-sm text-muted-foreground">{{ captionOf(board) }}</span>
          <!-- Presenting implies revealed (the database takes a hidden board off the table), so this one test covers both states. -->
          <NoticeBoardStateChip v-if="board.is_revealed" :state="isPresenting(board.id) ? 'presenting' : 'shown'" />
        </div>
      </RouterLink>
    </template>
    <template #row="{ item: board }">
      <EntityListRow
        :to="`/notice-boards/${board.id}`"
        :title="board.name"
        :subtitle="captionOf(board)"
        :fallback-icon="IconNoticeBoard"
        :tags="stateTags(board)"
        :cells="[countLine(board.id), stateTags(board).join(' · ')]"
      />
    </template>
  </DungeonCraftEntityGrid>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { storeToRefs } from "pinia";
import { RouterLink, useRouter } from "vue-router";
import { useCampaignNoticeBoardPins, useNoticeBoards } from "@/composables/noticeBoards/useNoticeBoards";
import { useNoticeBoardPlaces } from "@/composables/noticeBoards/useNoticeBoardPlaces";
import { useAllLocations } from "@/composables/locations/useLocations";
import { useLocationsUiStore } from "@/stores/ui/locations";
import { IconNoticeBoard } from "@/lib/icons";
import { toPinFace } from "@/lib/noticeBoard/faces";
import { usePresented } from "@/composables/campaign/usePresentation";
import { NOTICE_BOARD_STATE_LABELS, noticeBoardState } from "@/lib/noticeBoard/state";
import type { NoticeBoard, NoticeBoardPin as PinRow } from "@/types/noticeBoard.types";
import AppButton from "@/components/common/controls/AppButton.vue";
import EntityGridCard from "@/components/common/entity/EntityGridCard.vue";
import { useLowArt } from "@/composables/useLowArt";
import ListLayoutToggle from "@/components/common/list/ListLayoutToggle.vue";
import { useListLayout } from "@/composables/useListLayout";
import EntityListRow from "@/components/common/entity/EntityListRow.vue";
import NoticeBoardStateChip from "@/components/noticeBoard/NoticeBoardStateChip.vue";
import NoticeBoardPin from "@/components/noticeBoard/NoticeBoardPin.vue";
import NoticeBoardSurface from "@/components/noticeBoard/NoticeBoardSurface.vue";
import DungeonCraftEntityGrid from "@/components/dungeon-features/DungeonCraftEntityGrid.vue";

const { inCard = false } = defineProps<{ inCard?: boolean }>();

const router = useRouter();
const layout = useListLayout("notice-boards", "grid");
const { lowArt } = useLowArt();
const presented = usePresented();
const isPresenting = (boardId: string) => presented.value?.kind === "noticeBoard" && presented.value.id === boardId;

// Low art's ledger (#1179, frame 03): the pin count, then the board's state.
const BOARD_LEDGER = [
  { label: "Notices", track: "minmax(0,1fr)" },
  { label: "State", track: "8rem" },
];
const locationsUi = useLocationsUiStore();
const { data: boards, isLoading: boardsLoading } = useNoticeBoards();
// One read of the campaign's pins feeds every card's preview, instead of a request per board.
const { data: allPins } = useCampaignNoticeBoardPins();
// Filter state lives in the UI store so it survives opening a board and coming back.
const { noticeBoardsSearch } = storeToRefs(locationsUi);

// Where each board hangs, named in its caption (design 13 frame 26: "Redbrook · 6 notices").
const placesOfBoard = useNoticeBoardPlaces();
const { data: places } = useAllLocations();
const placeNameById = computed(() => new Map((places.value ?? []).map((place) => [place.id, place.name])));

const boardKey = (board: NoticeBoard) => board.id;

const filteredBoards = computed(() => {
  const list = boards.value ?? [];
  const q = noticeBoardsSearch.value.toLowerCase().trim();
  return q ? list.filter((b) => b.name.toLowerCase().includes(q)) : list;
});

const pinsByBoard = computed(() => {
  const map = new Map<string, PinRow[]>();
  for (const pin of allPins.value ?? []) {
    const list = map.get(pin.board_id);
    if (list) list.push(pin);
    else map.set(pin.board_id, [pin]);
  }
  return map;
});

/** Drafts are off the board, so they are off its preview too. */
function previewFaces(boardId: string) {
  return (pinsByBoard.value.get(boardId) ?? []).filter((p) => p.status !== "draft").map((p) => toPinFace(p, null));
}

function countLine(boardId: string): string {
  const up = (pinsByBoard.value.get(boardId) ?? []).filter((p) => p.status === "up").length;
  return `${up} ${up === 1 ? "notice" : "notices"} up`;
}

/** The place the board hangs at (the first, when it hangs at several), then its notices; just the notices when unhung. */
function captionOf(board: NoticeBoard): string {
  const placeName = (placesOfBoard.value.get(board.id) ?? []).map((id) => placeNameById.value.get(id)).find((name) => !!name);
  return placeName ? `${placeName} · ${countLine(board.id)}` : countLine(board.id);
}

function stateTags(board: NoticeBoard): string[] {
  const state = noticeBoardState(board, isPresenting(board.id));
  return state ? [NOTICE_BOARD_STATE_LABELS[state]] : [];
}
</script>
