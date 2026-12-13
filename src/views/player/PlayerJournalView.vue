<template>
  <div class="space-y-4">

    <!-- New entry form -->
    <div v-if="showForm" class="rounded-lg border border-primary/30 bg-card overflow-hidden shadow-sm">
      <div
        class="h-1 w-full"
        :style="{ backgroundColor: JOURNAL_CATEGORIES[formCategory].color }"
      />
      <div class="p-4 flex flex-col gap-3">
        <!-- Category + title row -->
        <div class="flex flex-wrap items-center gap-2">
          <AppSelect
            v-model="formCategory"
            tone="muted"
            :style="{ color: JOURNAL_CATEGORIES[formCategory].color }"
          >
            <option v-for="[key, cat] in JOURNAL_CATEGORY_LIST" :key="key" :value="key">
              {{ cat.label }}
            </option>
          </AppSelect>
          <AppInput
            v-model="formTitle"
            tone="underline"
            size="lg"
            placeholder="Entry title (optional)…"
            class="flex-1 min-w-48 font-bold placeholder:text-muted-foreground/60"
          />
        </div>

        <!-- Content -->
        <RichTextEditor v-model="formContent" placeholder="Write your entry…" size="lg" allow-upload :entity-mention-items="mentionItems" />

        <!-- Context link row -->
        <div class="flex flex-wrap items-center gap-2">
          <AppSelect
            v-model="formRefType"
            tone="muted"
            class="text-muted-foreground"
            @change="formRefId = ''"
          >
            <option value="">No context</option>
            <option value="quest">Quest</option>
            <option value="npc">NPC</option>
            <option value="location">Location</option>
            <option value="item">Item</option>
            <option value="monster">Monster</option>
          </AppSelect>
          <AppSelect
            v-if="formRefType"
            v-model="formRefId"
            tone="muted"
            size="body"
            weight="normal"
            class="flex-1 min-w-32"
          >
            <option value="">Select</option>
            <option v-for="opt in refOptions" :key="opt.id" :value="opt.id">{{ opt.name }}</option>
          </AppSelect>
        </div>

        <!-- Footer row: privacy + actions -->
        <div class="flex items-center justify-between gap-2 pt-1">
          <div class="flex items-center gap-2 flex-wrap">
            <AppButton
              variant="subtle"
              size="sm"
              :active="!formIsPrivate"
              :tone="formIsPrivate ? undefined : 'success'"
              :icon="formIsPrivate ? IconLock : IconReveal"
              icon-size="xs"
              :label="formIsPrivate ? 'Private' : 'Shared'"
              @click="toggleFormPrivacy"
            />
            <AppCheckbox
              v-if="formIsPrivate"
              v-model="formSharedWithDm"
              size="sm"
              accent="amber"
              label-role="label-lg"
              label-weight="normal"
          label-class="text-ink-caution/80 "
              label="Share with DM"
            />
          </div>
          <div class="flex items-center gap-2">
            <AppButton variant="ghost" size="inline" @click="cancelForm">Cancel</AppButton>
            <AppButton
              variant="primary"
              size="sm"
              :icon="IconSave"
              :loading="saving"
              :disabled="isRteEmpty(formContent) || saving"
              @click="submitNew"
            >{{ saving ? 'Saving…' : 'Add Entry' }}</AppButton>
          </div>
        </div>
      </div>
    </div>

    <!-- Tab bar, with the open list's own actions at its right end: they act
         on the tab beside them, so they sit on its row rather than in a page
         header above it, and carry the tab rule on so it runs unbroken. On a
         phone the tabs need the width, so only the "+" stays beside them and
         Clear and sort drop to a row of their own underneath. -->
    <div class="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_auto_auto]">
      <TabBar
        :tabs="TABS"
        :model-value="activeTab"
        wrapper-class="col-start-1 row-start-1 min-w-0 overflow-x-auto"
        @update:model-value="setTab"
      />
      <div
        v-if="showClear || showSort"
        class="col-span-2 row-start-2 flex items-center justify-end gap-2 pt-3 sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:pt-0 sm:pb-1 sm:pl-2"
        :class="smUp && 'tab-bar-end border-b border-border'"
      >
        <AppButton
          v-if="showClear"
          variant="subtle"
          size="sm"
          label="Clear"
          @click="notesUi.resetJournalFilters()"
        />
        <SortControl
          v-if="showSort"
          v-model:sort-by="sortBy"
          v-model:sort-dir="sortDir"
          :options="sortOptions"
        />
      </div>
      <div
        v-if="showNewEntry"
        class="tab-bar-end col-start-2 row-start-1 flex items-center border-b border-border pb-1 pl-2 sm:col-start-3"
      >
        <AppButton
          variant="primary"
          size="sm"
          :icon="IconAdd"
          label="New Entry"
          collapse-label-on-mobile
          @click="openNew"
        />
      </div>
    </div>

    <!-- Tome tabs — one per document item currently in the party's inventory -->
    <PlayerJournalTomeStrip
      v-if="tomeTabs.length"
      :tome-tabs="tomeTabs"
      :active-tab="activeTab"
      @update:active-tab="setTab"
    />

    <!-- Only ever non-empty while an entry is open for editing (#946). -->
    <DraftConflictNotice :fields="conflictLabels" :on-discard="resetEdit" />

    <!-- Quest Log tab -->
    <PlayerJournalQuestLogTab
      v-if="activeTab === 'quest-log'"
      :is-loading="loadingQuests"
      :quests="playerQuests ?? []"
      :quest-groups="questGroups"
      :is-quest-new="isQuestNew"
    />

    <!-- Puzzles tab -->
    <PlayerJournalPuzzlesTab
      v-else-if="activeTab === 'puzzles'"
      :is-loading="loadingPuzzles"
      :puzzles="puzzles ?? []"
    />

    <!-- DM Notes tab -->
    <PlayerJournalDmNotesTab
      v-else-if="activeTab === 'dm-notes'"
      :is-loading="loadingNotes || loadingRecaps"
      :dm-notes="dmNotes"
      :selected-note="selectedNote"
      :is-note-new="isNoteNew"
      :format-date="formatDate"
      @toggle-note="toggleNote"
    />

    <!-- My story: the character's backstory, written together with the DM (#1226 story 10) -->
    <PlayerJournalStoryTab v-else-if="activeTab === 'story'" />

    <!-- Sessions: the Chronicle, the DM's shared write-up of each session -->
    <PlayerJournalSessionsTab v-else-if="activeTab === 'sessions'" />

    <!-- The World tab: truths and the lore the party has been told (#1226) -->
    <PlayerJournalWorldTab v-else-if="activeTab === 'world'" />

    <!-- Handouts tab -->
    <PlayerJournalHandoutsTab
      v-else-if="activeTab === 'handouts'"
      :is-loading="loadingHandouts"
      :handouts="handouts ?? []"
      :is-new="isHandoutNew"
      :format-date="formatDate"
    />

    <!-- Notice Boards tab -->
    <PlayerJournalNoticeBoardsTab
      v-else-if="activeTab === 'notice-boards'"
      :is-loading="loadingNoticeBoards"
      :boards="noticeBoards ?? []"
      :is-new="isNoticeBoardNew"
    />

    <!-- Party Journal tab -->
    <PlayerJournalPartyTab
      v-else-if="activeTab === 'party'"
      :is-loading="isLoading"
      :visible-entries="visibleEntries"
      :filter-category="filterCategory"
      :expanded="expanded"
      :category-icon="categoryIcon"
      :content-preview="contentPreview"
      :format-date="formatDate"
      :author-name="authorName"
      @update:filter-category="filterCategory = $event"
      @toggle="toggleExpand"
    />

    <!-- Tome tab (dynamic — one of tomeTabs is active) -->
    <PlayerJournalTomeTab
      v-else-if="activeTome"
      :item="activeTome.item"
    />

    <!-- My Journal tab (default) -->
    <PlayerJournalMyTab
      v-else
      :is-loading="isLoading"
      :visible-entries="visibleEntries"
      :sort-by="sortBy"
      :filter-category="filterCategory"
      :expanded="expanded"
      :editing-id="editingId"
      :edit-form="editDraft"
      :edit-ref-options="editRefOptions"
      :saving="saving"
      :mention-items="mentionItems"
      :category-icon="categoryIcon"
      :content-preview="contentPreview"
      :format-date="formatDate"
      :is-rte-empty="isRteEmpty"
      @update:filter-category="filterCategory = $event"
      @toggle="toggleExpand"
      @start-edit="startEdit"
      @remove-entry="removeEntry"
      @edit-form-change="(patch) => Object.assign(editDraft, patch)"
      @cancel-edit="cancelEdit"
      @submit-edit="submitEdit"
      @reorder="reorderMyEntries"
    />
  </div>
</template>

<script setup lang="ts">
import type { SortOption } from "@/lib/sortOptions";
import { useAbove } from "@/composables/useBreakpoint";
import { useConfirm } from "@/composables/useConfirm";
const { confirm } = useConfirm();
import { ref, computed, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { IconAdd, IconCalendarDays, IconFeather, IconLock, IconMessage, IconPopulate, IconReveal, IconSave, IconScrollText, IconSearch, IconStar } from '@/lib/icons';
import TabBar from "@/components/common/controls/TabBar.vue";
import SortControl from "@/components/common/controls/SortControl.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import DraftConflictNotice from "@/components/common/feedback/DraftConflictNotice.vue";
import { useJournalScratch } from "@/composables/notes/useJournalScratch";
import { useRecordDraft } from "@/composables/useRecordDraft";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import PlayerJournalMyTab from "./PlayerJournalMyTab.vue";
import PlayerJournalPartyTab from "./PlayerJournalPartyTab.vue";
import PlayerJournalDmNotesTab from "./PlayerJournalDmNotesTab.vue";
import PlayerJournalStoryTab from "./PlayerJournalStoryTab.vue";
import PlayerJournalWorldTab from "./PlayerJournalWorldTab.vue";
import PlayerJournalSessionsTab from "./PlayerJournalSessionsTab.vue";
import PlayerJournalHandoutsTab from "./PlayerJournalHandoutsTab.vue";
import PlayerJournalNoticeBoardsTab from "./PlayerJournalNoticeBoardsTab.vue";
import { usePlayerNoticeBoards } from "@/composables/noticeBoards/usePlayerNoticeBoards";
import { listedNotes } from "@/lib/notes/noteSessions";
import { usePlayerCanon } from "@/composables/canon/usePlayerCanon";
import { usePlayerRecapNoteIds } from "@/composables/sessions/useRecapNote";
import { usePlayerHandouts } from "@/scriptorium/public/composables/usePlayerHandouts";
import PlayerJournalQuestLogTab from "./PlayerJournalQuestLogTab.vue";
import PlayerJournalPuzzlesTab from "./PlayerJournalPuzzlesTab.vue";
import PlayerJournalTomeTab from "./PlayerJournalTomeTab.vue";
import PlayerJournalTomeStrip from "./PlayerJournalTomeStrip.vue";
import type { Component } from "vue";
import {
  useMyJournalEntries, useSharedJournalEntries,
  useCreateJournalEntry, useUpdateJournalEntry, useDeleteJournalEntry,
  useReorderJournalEntries, withoutFallenCharacterNotes,
  JOURNAL_CATEGORIES, JOURNAL_CATEGORY_LIST,
} from "@/composables/notes/usePlayerJournal";
import { useCampaignMemorials } from "@/composables/memorials/useMemorials";
import { useNotesUiStore } from "@/stores/ui/notes";
import { storeToRefs } from "pinia";
import { sortEntities, type SortField } from "@/lib/noteSort";
import { useMarkRead } from "@/composables/player/useReadItems";
import { useMyUnread, useIsUnread, unreadIdsOf } from "@/composables/player/useMyUnread";
import { QUEST_LOG_STATUSES, usePlayerUnread } from "@/composables/player/usePlayerUnread";
import type { JournalCategory, PlayerJournalEntry, PlayerJournalEntryUpdate, JournalRefType } from "@/composables/notes/usePlayerJournal";
import { usePlayerVisibleQuests } from "@/composables/quests/useQuests";
import type { Quest } from "@/types/quest.types";
import { usePlayerVisiblePuzzles } from "@/composables/dungeon-features/usePuzzles";
import { useSharedNpcs } from "@/composables/npcs/useNpcs";
import { useSharedLocations } from "@/composables/locations/useLocations";
import { usePartyInventory } from "@/composables/items/usePartyInventory";
import { usePlayerItemProjection } from "@/composables/items/useItems";
import { useStoredItemRefs } from "@/composables/items/useStoredItemRefs";
import { inventoryItemRef } from "@/lib/itemRef";
import { usePlayerMonstersByIds } from "@/composables/monsters/usePlayerMonstersByIds";
import { usePlayerDiscoveries } from "@/composables/encounters/useDiscoveredMonsters";
import { usePlayerVisibleNotes } from "@/composables/notes/useNotes";
import { usePlayerEntityMentionItems } from "@/composables/player/usePlayerEntityMentionItems";
import { useAuthStore } from "@/stores/auth";
import { useMemberByUserId } from "@/composables/campaign/useCampaignMembers";
import RichTextEditor from "@/components/common/richtext/RichTextEditor.vue";

// ── Mention items ─────────────────────────────────────────────────────────────
const { mentionItems } = usePlayerEntityMentionItems();

// ── Data ───────────────────────────────────────────────────────────────────────
const { data: myRaw,     isLoading: loadingMine }   = useMyJournalEntries();
const { data: sharedRaw, isLoading: loadingShared } = useSharedJournalEntries();
// A fallen character's Character notes live in the Hall of the Fallen, not in the live journal.
const { data: memorials, isLoading: loadingMemorials } = useCampaignMemorials();
const myEntries     = computed(() => withoutFallenCharacterNotes(myRaw.value ?? [], memorials.value));
const sharedEntries = computed(() => withoutFallenCharacterNotes(sharedRaw.value ?? [], memorials.value));
const isLoading = computed(() => loadingMine.value || loadingShared.value || loadingMemorials.value);
const { memberByUserId } = useMemberByUserId();

// Entity data for context picker — player-scoped to avoid leaking DM data
const auth = useAuthStore();
const { data: playerQuests, isLoading: loadingQuests } = usePlayerVisibleQuests();
const { data: puzzles, isLoading: loadingPuzzles } = usePlayerVisiblePuzzles();
const { data: sharedNpcs }        = useSharedNpcs();
const { data: sharedLocations }   = useSharedLocations();
const { data: inventory }         = usePartyInventory();
const { data: resolvableItems } = usePlayerItemProjection();
// A carried tome resolves by id whatever the table's edition or books are now (#961).
const { items: allVisibleItems } = useStoredItemRefs(
  () => (inventory.value ?? []).map(inventoryItemRef),
  resolvableItems,
);
const { data: playerDiscoveries } = usePlayerDiscoveries();
// Only the monsters the player has met are offered as a context link, so only those are read.
const { data: discoveredMonsters } = usePlayerMonstersByIds(() =>
  (playerDiscoveries.value ?? []).map((d) => d.library_monster_id ?? d.monster_id),
);

// ── Mutations ─────────────────────────────────────────────────────────────────
const { mutateAsync: create } = useCreateJournalEntry();
const { mutateAsync: update } = useUpdateJournalEntry();
const { mutateAsync: del }    = useDeleteJournalEntry();
const { mutate: reorderJournal } = useReorderJournalEntries();

// ── Sort ────────────────────────────────────────────────────────────────────────
const notesUi = useNotesUiStore();
const { journalSortBy: sortBy, journalSortDir: sortDir, journalFilterCategory: filterCategory } = storeToRefs(notesUi);

const SORT_OPTIONS_FULL = [
  { value: "created", label: "Created", order: "date" },
  { value: "updated", label: "Updated", order: "date" },
  { value: "title", label: "Title", order: "text" },
  { value: "manual", label: "Manual", order: "fixed" },
] as const satisfies readonly SortOption<SortField>[];
// Party Journal holds other players' entries, which the current player can't reorder.
const SORT_OPTIONS_NO_MANUAL = SORT_OPTIONS_FULL.filter((o) => o.value !== "manual");

const smUp = useAbove("sm");
const showSort = computed(() => ["mine", "party", "dm-notes"].includes(activeTab.value));
const showClear = computed(
  () => notesUi.journalHasActiveFilters && (activeTab.value === "mine" || activeTab.value === "party"),
);
// A tome tab and the DM's, handout, board, quest and puzzle tabs hold nothing the player writes.
const showNewEntry = computed(
  () => !activeTome.value && !["dm-notes", "handouts", "notice-boards", "quest-log", "puzzles", "world", "story", "sessions"].includes(activeTab.value),
);
const sortOptions = computed(() =>
  activeTab.value === "party" ? SORT_OPTIONS_NO_MANUAL : SORT_OPTIONS_FULL,
);

function reorderMyEntries(ids: string[]) {
  reorderJournal(ids);
}

// ── Category icon map ─────────────────────────────────────────────────────────
const CAT_ICONS: Record<JournalCategory, Component> = {
  adventure: IconScrollText,
  clue:      IconSearch,
  discovery: IconStar,
  session:   IconCalendarDays,
  character: IconFeather,
  rumor:     IconMessage,
};
function categoryIcon(cat: string): Component {
  return CAT_ICONS[cat as JournalCategory] ?? IconPopulate;
}

// ── DM Notes ──────────────────────────────────────────────────────────────────
// The server projection: secret blocks stripped, and a DM playing a member
// sees exactly that member's notes.
const { data: notesRaw, isLoading: loadingNotes } = usePlayerVisibleNotes();
const { recapIds, isLoading: loadingRecaps } = usePlayerRecapNoteIds();
const dmNotes = computed(() => {
  // Session recaps are read on the Sessions tab, so DM Notes lists the rest.
  if (!recapIds.value) return [];
  const list = listedNotes(notesRaw.value ?? [], recapIds.value);
  // Pinned float to the top (except in manual mode, which is a pure user order);
  // within each group apply the chosen sort.
  if (sortBy.value === "manual") return sortEntities(list, "manual", sortDir.value);
  const pinned = sortEntities(list.filter((n) => n.is_pinned), sortBy.value, sortDir.value);
  const rest = sortEntities(list.filter((n) => !n.is_pinned), sortBy.value, sortDir.value);
  return [...pinned, ...rest];
});

// A note or quest is new when it was revealed to this character and not read since: the set the nav dot reads, never `updated_at`.
const isNoteNew = useIsUnread("note");
const isQuestNew = useIsUnread("quest");
// A handout is new when it was revealed to this character and not read since: the set the nav dot reads, never `updated_at`.
const { data: myUnread } = useMyUnread();
const newHandoutIds = computed(() => unreadIdsOf(myUnread.value, "handout"));
const isHandoutNew = (id: string) => newHandoutIds.value.has(id);
const { data: handouts, isLoading: loadingHandouts } = usePlayerHandouts();
const isNoticeBoardNew = useIsUnread("notice_board");
const { data: noticeBoards, isLoading: loadingNoticeBoards } = usePlayerNoticeBoards();
const { mutate: markRead } = useMarkRead();

const selectedNote = ref<string | null>(null);
function toggleNote(id: string) {
  if (selectedNote.value !== id) markRead({ entityType: "note", entityId: id });
  selectedNote.value = selectedNote.value === id ? null : id;
}

// ── Tabs ──────────────────────────────────────────────────────────────────────
const route = useRoute();
const router = useRouter();

// `(string & {})` (see quest.types.ts QuestBeatKind for the same trick) keeps
// the five static ids literal for autocomplete/comparison while still
// admitting an arbitrary tome item id — TabBar's own T stays inferred as
// this widened type wherever activeTab feeds it, so the static tabs simply
// show none-active while a tome tab is open.
type TabId = "mine" | "party" | "quest-log" | "puzzles" | "dm-notes" | "handouts" | "notice-boards" | "world" | "story" | "sessions" | (string & {});
const VALID_TABS: TabId[] = ["mine", "sessions", "story", "party", "world", "quest-log", "puzzles", "dm-notes", "handouts", "notice-boards"];

// One tab per document item currently in the party's inventory — derived
// from the inventory + player-visible-items queries rather than stored
// state, so losing the item drops its inventory row, which drops it here,
// which drops the tab. Both queries live-sync already.
const tomeTabs = computed(() => {
  const carriedItemIds = new Set(
    (inventory.value ?? [])
      .map((inv) => inventoryItemRef(inv))
      .filter((id): id is string => id !== null),
  );
  return allVisibleItems.value
    .filter((it) => carriedItemIds.has(it.id) && it.content !== null)
    .map((it) => ({ id: it.id, label: it.name, item: it }));
});

const activeTab = computed<TabId>(() => {
  const q = route.query.tab as string;
  if (VALID_TABS.includes(q as TabId)) return q as TabId;
  if (tomeTabs.value.some((t) => t.id === q)) return q as TabId;
  return "mine";
});
const activeTome = computed(() => tomeTabs.value.find((t) => t.id === activeTab.value) ?? null);
function setTab(id: TabId) {
  router.replace({ query: { tab: id } });
}

const TABS = computed(() => [
  { id: "mine"      as const, label: "My Journal",    count: myEntries.value?.length ?? 0 },
  { id: "sessions"  as const, label: "Sessions",      count: sessionCount.value, dot: unread.value.sessions },
  { id: "story"     as const, label: "My story",      dot: unread.value.story },
  { id: "party"     as const, label: "Party Journal", count: sharedEntries.value?.length ?? 0 },
  { id: "world"     as const, label: "The World",     count: worldCount.value, dot: unread.value.world },
  // Count only quests that fall into a rendered group (see questGroups) — shared
  // `undiscovered` quests would otherwise inflate the badge past the visible list.
  { id: "quest-log" as const, label: "Quest Log",     count: (playerQuests.value ?? []).filter((q) => QUEST_LOG_STATUSES.includes(q.status)).length, dot: unread.value.quests },
  { id: "puzzles"   as const, label: "Puzzles",       count: puzzles.value?.length ?? 0, dot: unread.value.puzzles },
  { id: "dm-notes"  as const, label: "DM Notes",      count: dmNotes.value.length, dot: unread.value.dmNotes },
  { id: "handouts"  as const, label: "Handouts",      count: handouts.value?.length ?? 0, dot: unread.value.handouts },
  { id: "notice-boards" as const, label: "Notice Boards", count: noticeBoards.value?.length ?? 0, dot: unread.value.noticeBoards },
]);

// A tab dot is the same rule as the card dots below it (usePlayerUnread), so a
// tab never promises news its list does not show.
const { sections: unread } = usePlayerUnread();
const { world: playerWorld } = usePlayerCanon();
const worldCount = computed(() => {
  const w = playerWorld.value;
  return w ? w.onlyMine.length + w.known.length + w.lore.length + w.premise.length + w.revealed.length : 0;
});
/** The Chronicle: the shared session recaps, read on the Sessions tab. */
const sessionCount = computed(() => (notesRaw.value ?? []).filter((n) => recapIds.value?.has(n.id)).length);

const questGroups = computed<[string, Quest[]][]>(() => [
  ["Active",    (playerQuests.value ?? []).filter((q) => q.status === "active")],
  ["Completed", (playerQuests.value ?? []).filter((q) => q.status === "completed")],
  ["Failed",    (playerQuests.value ?? []).filter((q) => q.status === "failed")],
]);

// ── Filters ───────────────────────────────────────────────────────────────────
// filterCategory lives in a domain UI store (Filter State Pattern) — survives navigation.

const visibleEntries = computed(() => {
  let entries = activeTab.value === "mine"
    ? (myEntries.value ?? [])
    : (sharedEntries.value ?? []);
  if (filterCategory.value) {
    entries = entries.filter((e) => e.category === filterCategory.value);
  }
  return sortEntities(entries, sortBy.value, sortDir.value);
});

// ── Expand/collapse ───────────────────────────────────────────────────────────
const expanded  = ref<string | null>(null);
const editingId = ref<string | null>(null);

function toggleExpand(id: string) {
  if (expanded.value === id) {
    expanded.value  = null;
    editingId.value = null;
  } else {
    expanded.value  = id;
    editingId.value = null;
  }
}

// ── New entry form ────────────────────────────────────────────────────────────
const showForm   = ref(false);

const formCategory   = ref<JournalCategory>("adventure");
const formTitle      = ref("");
const formContent    = ref("");
const formIsPrivate    = ref(true);
const formSharedWithDm = ref(false);
const formRefType      = ref<JournalRefType | "">("");
const formRefId      = ref("");
const saving         = ref(false);

function openNew() {
  showForm.value = true;
}

// ── Hearth scratch pad hand-off ───────────────────────────────────────────────
// "Add to journal" on the Hearth arrives with `?from=scratch`: open the same new-entry
// form with the pad's text as its body. The pad is only cleared once that entry is saved.
const scratch = useJournalScratch();
const fromScratch = ref(false);

function consumeScratchFlag() {
  if (route.query.from !== "scratch") return;
  const { from: _from, ...rest } = route.query;
  void router.replace({ query: rest });
  if (scratch.isBlank.value) return openNew();
  formContent.value = scratch.content.value;
  fromScratch.value = true;
  openNew();
}
watch(() => route.query.from, consumeScratchFlag, { immediate: true });

function toggleFormPrivacy() {
  formIsPrivate.value = !formIsPrivate.value;
  if (!formIsPrivate.value) formSharedWithDm.value = false;
}

function cancelForm() {
  showForm.value = false;
  fromScratch.value = false;
  formTitle.value = "";
  formContent.value = "";
  formRefType.value = "";
  formRefId.value = "";
  formSharedWithDm.value = false;
}

// Context options based on selected ref type (shared between create + edit forms)
function getRefOptions(refType: string): { id: string; name: string }[] {
  switch (refType) {
    case "quest":     return (playerQuests.value ?? []).map((q) => ({ id: q.id, name: q.title }));
    case "npc":       return (sharedNpcs.value ?? []).map((n) => ({ id: n.id, name: n.name ?? "???" }));
    case "location":  return (sharedLocations.value ?? []).map((l) => ({ id: l.id, name: l.name }));
    case "item": {
      const myMemberId = auth.linkedPartyMemberId;
      return (inventory.value ?? [])
        .filter((i) => i.carried_by === myMemberId || i.carried_by === null)
        .map((i) => ({ id: i.id, name: i.name }));
    }
    case "monster": {
      const discoveries = playerDiscoveries.value ?? [];
      return discoveries.flatMap((d) => {
        const id = d.library_monster_id ?? d.monster_id;
        const m = id ? discoveredMonsters.value.get(id) : undefined;
        return m ? [{ id: m.id, name: m.name }] : [];
      });
    }
    // "encounter" is intentionally not offered to players — useEncounters is
    // owner-only by RLS, so the list was always empty.
    default:          return [];
  }
}

const refOptions = computed(() => getRefOptions(formRefType.value));
const editRefOptions = computed(() => getRefOptions(editDraft.ref_type));

function resolveLabel(refType: string, refId: string, options: { id: string; name: string }[]): string | null {
  if (!refType || !refId) return null;
  const opt = options.find((o) => o.id === refId);
  if (!opt) return null;
  return `${refType.charAt(0).toUpperCase() + refType.slice(1)}: ${opt.name}`;
}

async function submitNew() {
  if (isRteEmpty(formContent.value)) return;
  saving.value = true;
  try {
    await create({
      title:          formTitle.value.trim() || null,
      content:        formContent.value,
      category:       formCategory.value,
      tags:           [],
      is_private:     formIsPrivate.value,
      shared_with_dm: formSharedWithDm.value,
      ref_type:       (formRefType.value as JournalRefType) || null,
      ref_id:     formRefId.value || null,
      ref_label:  resolveLabel(formRefType.value, formRefId.value, refOptions.value),
    });
    if (fromScratch.value) scratch.clear();
    cancelForm();
  } finally {
    saving.value = false;
  }
}

// ── Edit ──────────────────────────────────────────────────────────────────────
// The open entry's form is a draft of the entry as the server last reported it,
// so an edit made on another device reaches the form, and saving sends only the
// columns this player changed (#946).
interface EntryDraft {
  title:          string | null;
  content:        string;
  category:       JournalCategory;
  is_private:     boolean;
  shared_with_dm: boolean;
  ref_type:       string;
  ref_id:         string;
}

function toEntryDraft(entry: PlayerJournalEntry | null): EntryDraft {
  return {
    title:          entry?.title ?? null,
    content:        entry?.content ?? "",
    category:       entry?.category ?? "adventure",
    is_private:     entry?.is_private ?? true,
    shared_with_dm: entry?.shared_with_dm ?? false,
    ref_type:       entry?.ref_type ?? "",
    ref_id:         entry?.ref_id ?? "",
  };
}

// ref_label is not here: it depends on the live option lists, so it is added
// below only when the context link itself changed.
function buildEntryRow(d: EntryDraft) {
  return {
    title:          d.title?.trim() || null,
    content:        d.content,
    category:       d.category,
    is_private:     d.is_private,
    shared_with_dm: d.shared_with_dm,
    ref_type:       (d.ref_type as JournalRefType) || null,
    ref_id:         d.ref_id || null,
  };
}

const editingEntry = computed(() => (myEntries.value ?? []).find((e) => e.id === editingId.value) ?? null);

const { draft: editDraft, conflicts, changes, commit, reset: resetEdit } = useRecordDraft({
  source: () => editingEntry.value,
  identity: (entry) => entry.id,
  toDraft: toEntryDraft,
});

const CONFLICT_LABELS: Record<keyof EntryDraft, string> = {
  title: "Title",
  content: "Entry text",
  category: "Category",
  is_private: "Privacy",
  shared_with_dm: "Share with DM",
  ref_type: "Context",
  ref_id: "Context",
};
const conflictLabels = computed(() => [...new Set(conflicts.value.map((key) => CONFLICT_LABELS[key]))]);

// The draft outlives the form: closing it by any route (Cancel, collapsing the
// card, saving) must not bring a discarded edit back on the next open.
watch(editingId, (id) => {
  if (!id) resetEdit();
});

function startEdit(entry: PlayerJournalEntry) {
  editingId.value = entry.id;
}

function cancelEdit() {
  editingId.value = null;
}

async function submitEdit() {
  if (!editingId.value || isRteEmpty(editDraft.content)) return;
  saving.value = true;
  try {
    const changed: PlayerJournalEntryUpdate = changes(buildEntryRow);
    if (changed.ref_type !== undefined || changed.ref_id !== undefined) {
      changed.ref_label = resolveLabel(editDraft.ref_type, editDraft.ref_id, editRefOptions.value);
    }
    if (Object.keys(changed).length > 0) await update({ id: editingId.value, update: changed });
    commit();
    editingId.value = null;
  } finally {
    saving.value = false;
  }
}

async function removeEntry(entry: PlayerJournalEntry) {
  if (!await confirm("Delete this journal entry?")) return;
  if (expanded.value === entry.id) expanded.value = null;
  await del(entry.id);
}

// ── Helpers ───────────────────────────────────────────────────────────────────
type TiptapNode = { type?: string; text?: string; content?: TiptapNode[] };

function extractNodeText(node: TiptapNode): string {
  if (node.type === "text") return node.text ?? "";
  if (node.content) return node.content.map(extractNodeText).join(
    node.type === "doc" || node.type === "paragraph" ? "\n" : "",
  );
  return "";
}

function plainText(content: string): string {
  try {
    return extractNodeText(JSON.parse(content) as TiptapNode).trim();
  } catch {
    return content;
  }
}

function isRteEmpty(val: string): boolean {
  return !val || plainText(val).length === 0;
}

function contentPreview(content: string): string {
  const text = plainText(content).replace(/\n+/g, " ").trim();
  return text.slice(0, 200) + (text.length > 200 ? "…" : "");
}

function authorName(entry: PlayerJournalEntry): string | null {
  return memberByUserId.value[entry.user_id]?.display_name ?? null;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}
</script>
