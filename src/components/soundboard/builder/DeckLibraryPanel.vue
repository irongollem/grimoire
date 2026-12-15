<template>
  <div class="flex h-full min-h-0 flex-col gap-3">
    <div class="space-y-2">
      <div class="flex items-baseline justify-between gap-2">
        <!-- On a phone the sheet's own title says it. -->
        <h2 v-if="canDrag" class="text-heading-sm text-foreground">Library</h2>
        <span class="text-caption text-muted-foreground">{{ countLabel }}</span>
      </div>
      <ListSearchInput v-model="soundboardUi.soundboardSearchQuery" :inline="false" placeholder="Search sounds and scenes…" />
      <!-- One filter row: it replaces the old category filter and the Sounds/Scenes/Playlists switch. Scrolls sideways on a phone. -->
      <div class="flex items-center gap-1.5">
        <div class="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-1" role="group" aria-label="What to list">
          <AppButton
            v-for="opt in KINDS"
            :key="opt.value"
            variant="chip"
            size="sm"
            class="shrink-0 pointer-coarse:min-h-11"
            :label="opt.label"
            :active="soundboardUi.soundboardLibraryKind === opt.value"
            @click="soundboardUi.soundboardLibraryKind = opt.value"
          />
        </div>
        <AppButton
          v-if="soundboardUi.soundboardHasActiveFilters"
          variant="link"
          size="inline"
          label="Clear"
          class="shrink-0"
          @click="soundboardUi.resetSoundboardFilters()"
        />
      </div>
    </div>

    <p v-if="targetLabel !== null && !canDrag" class="rounded-md border border-primary/40 bg-primary/10 px-3 py-2 text-caption text-foreground">
      Filling <strong>{{ targetLabel }}</strong>. Pick a sound to put it there.
    </p>
    <p v-else class="text-caption text-muted-foreground">{{ hint }}</p>

    <StarterScenesCard v-if="soundboardUi.soundboardLibraryKind === 'scene' && scenesEmpty" compact />

    <div v-if="rows.length > 0" ref="listEl" class="min-h-0 flex-1 space-y-2 overflow-y-auto" aria-label="Library">
      <section v-if="fresh.length > 0" aria-label="New">
        <h3 class="px-2 pb-1 text-label-lg text-primary">New</h3>
        <ul class="space-y-0.5">
          <DeckLibraryRow v-for="row in fresh" :key="row.key" v-bind="rowProps(row)" fresh @place="emit('place', row.placement)" @preview="preview(row)" @edit="openEdit(row)" />
        </ul>
      </section>
      <section aria-label="All, A to Z">
        <h3 v-if="fresh.length > 0" class="px-2 pb-1 text-label-lg text-muted-foreground">All, A to Z</h3>
        <ul class="space-y-0.5">
          <DeckLibraryRow v-for="row in shown" :key="row.key" v-bind="rowProps(row)" @place="emit('place', row.placement)" @preview="preview(row)" @edit="openEdit(row)" />
          <li v-if="rest.length > shown.length" class="px-2 py-2 text-caption text-muted-foreground">
            Showing {{ shown.length }} of {{ rest.length }}. Search to narrow the list.
          </li>
        </ul>
      </section>
    </div>
    <!-- A kind on its own is not a miss: an empty one says what to add. -->
    <p v-else-if="soundboardUi.soundboardSearchQuery !== ''" class="py-6 text-center text-body italic text-muted-foreground">
      Nothing here matches your filters.
    </p>
    <p v-else class="py-6 text-center text-body italic text-muted-foreground">{{ emptyText }}</p>

    <div class="flex flex-wrap gap-2">
      <AppButton variant="primary" size="sm" :icon="IconAdd" label="Add sound" @click="openAddSound" />
      <AppButton v-if="campaign.canGenerate" variant="outline" size="sm" :icon="IconMusicNote" label="Compose a track" @click="composeTrack" />
      <AppButton
        v-if="soundboardUi.soundboardLibraryKind === 'scene' || soundboardUi.soundboardLibraryKind === 'playlist'"
        variant="tinted"
        tone="primary"
        size="sm"
        :icon="IconAdd"
        :label="soundboardUi.soundboardLibraryKind === 'scene' ? 'New scene' : 'New playlist'"
        @click="openNewPlaylist"
      />
    </div>

    <PlaylistEditorDialog
      :open="editorOpen"
      :playlist="editTarget"
      :default-type="soundboardUi.soundboardLibraryKind === 'scene' ? 'ambient' : 'music'"
      @close="closeEditor"
    />
    <SoundEditDialog :sound="editSound" @close="editSoundId = null" />
    <PaywallModal v-model="soundPaywall" resource="sounds" />
    <PaywallModal v-model="playlistPaywall" resource="soundboard_playlists" />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { IconAdd, IconMusicNote } from "@/lib/icons";
import { useOpenGenerator } from "@/composables/ask/useOpenGenerator";
import { useSounds } from "@/composables/soundboard/useSounds";
import { usePlaylists, usePlaylistsTracks, useFetchPlaylistTracks } from "@/composables/soundboard/useSoundboardPlaylists";
import { useAudibleCheck, useSoundToggle } from "@/composables/soundboard/useSoundPlayback";
import { useQuota } from "@/composables/billing/useQuota";
import { useCampaignStore } from "@/stores/campaign";
import { useSoundboardStore } from "@/stores/soundboard";
import { useSoundboardUiStore, type LibraryKind } from "@/stores/ui/soundboard";
import type { SoundboardPlaylist } from "@/types/sound.types";
import AppButton from "@/components/common/controls/AppButton.vue";
import ListSearchInput from "@/components/common/list/ListSearchInput.vue";
import PaywallModal from "@/components/common/overlays/PaywallModal.vue";
import StarterScenesCard from "../StarterScenesCard.vue";
import PlaylistEditorDialog from "../PlaylistEditorDialog.vue";
import SoundEditDialog from "../SoundEditDialog.vue";
import DeckLibraryRow from "./DeckLibraryRow.vue";
import { libraryRows, splitNew, type LibraryPlacement, type LibraryRow } from "./libraryRows";

const { usedSoundIds, usedPlaylistIds, locked, targetLabel, canDrag = true, focusSoundId = null } = defineProps<{
  /** Sounds already on the current page. */
  usedSoundIds: ReadonlySet<string>;
  usedPlaylistIds: ReadonlySet<string>;
  /** The deck is locked: nothing can be added or dragged. Preview and Edit still work. */
  locked: boolean;
  /** What an add would fill, e.g. "Music, row 4", when an empty slot is selected; else null (the next free slot). */
  targetLabel: string | null;
  /** False in the phone's sheet, which covers the deck: there is nothing to drag onto, so the hint must not say to. */
  canDrag?: boolean;
  /** A sound to bring into view and mark (a track just made), once it is in the list. */
  focusSoundId?: string | null;
}>();
const emit = defineEmits<{ place: [placement: LibraryPlacement]; focused: [] }>();

const KINDS: readonly { value: LibraryKind; label: string }[] = [
  { value: "all", label: "All" },
  { value: "music", label: "Tracks" },
  { value: "ambient", label: "Ambience" },
  { value: "effects", label: "Effects" },
  { value: "scene", label: "Scenes" },
  { value: "playlist", label: "Playlists" },
];

// Long enough for any real library; past it the DM searches instead of scrolling.
const ROW_CAP = 300;

const soundboardUi = useSoundboardUiStore();
const store = useSoundboardStore();
const campaign = useCampaignStore();
const { open: openGenerator } = useOpenGenerator();

const { data: sounds } = useSounds();
const { data: playlists } = usePlaylists();
const { byPlaylist } = usePlaylistsTracks(() => (playlists.value ?? []).map((pl) => pl.id));
const fetchTracks = useFetchPlaylistTracks();
const isAudible = useAudibleCheck();
const toggleSound = useSoundToggle();

const trackCounts = computed(() => {
  const counts = new Map<string, number>();
  for (const [id, tracks] of byPlaylist.value ?? []) counts.set(id, tracks.length);
  return counts;
});

const rows = computed(() =>
  libraryRows(sounds.value ?? [], playlists.value ?? [], trackCounts.value, {
    query: soundboardUi.soundboardSearchQuery,
    kind: soundboardUi.soundboardLibraryKind,
  }),
);
// What was added in the last few days goes on top and is not repeated below.
const split = computed(() => splitNew(rows.value, Date.now()));
const fresh = computed(() => split.value.fresh);
const rest = computed(() => split.value.rest);
const shown = computed(() => rest.value.slice(0, ROW_CAP));
const scenesEmpty = computed(() => !(playlists.value ?? []).some((pl) => pl.playlist_type === "ambient"));
const countLabel = computed(() => {
  const n = (sounds.value ?? []).length;
  return `${n} ${n === 1 ? "sound" : "sounds"}`;
});

function rowProps(row: LibraryRow) {
  return {
    row,
    onPage: isOnPage(row),
    playing: isPlaying(row),
    locked,
    canDrag,
    targetLabel,
    highlighted: row.key === highlightKey.value,
  };
}

const hint = computed(() => {
  if (locked) return "The deck is locked. Unlock it to add, or preview and edit a row from here.";
  return canDrag
    ? "Drag a row onto the deck, or press + to fill the selected slot or the next free one."
    : "Tap + on a row to put it on the deck. The play button previews it.";
});

// ── Focusing a sound ──────────────────────────────────────────────────────
// A track the Familiar just made lands here with no page of its own, so the board sends the DM to this row: the
// library with nothing filtering it out, scrolled to and marked for a moment so the eye finds it.

const HIGHLIGHT_MS = 4000;
const listEl = ref<HTMLElement | null>(null);
const highlightKey = ref<string | null>(null);
let highlightTimer: ReturnType<typeof setTimeout> | undefined;

watch(
  [() => focusSoundId, sounds],
  async ([id, all]) => {
    const sound = id === null ? undefined : (all ?? []).find((s) => s.id === id);
    if (id === null || sound === undefined) return;
    const key = `sound:${id}`;
    // A filter that would hide it (the kind, or a search it does not match) is cleared first.
    if (!rows.value.some((row) => row.key === key)) soundboardUi.resetSoundboardFilters();
    // Past the row cap the row is not drawn at all: its name narrows the list to it.
    if (!fresh.value.some((row) => row.key === key) && !shown.value.some((row) => row.key === key)) soundboardUi.soundboardSearchQuery = sound.name;
    highlightKey.value = key;
    clearTimeout(highlightTimer);
    highlightTimer = setTimeout(() => (highlightKey.value = null), HIGHLIGHT_MS);
    emit("focused");
    await nextTick();
    listEl.value?.querySelector(`[data-row-key="${key}"]`)?.scrollIntoView?.({ block: "center" });
  },
  { immediate: true },
);
onBeforeUnmount(() => clearTimeout(highlightTimer));

const EMPTY_TEXT: Record<LibraryKind, string> = {
  all: "Nothing in the library yet. Add a sound to build your deck.",
  music: "No tracks yet. Add one or compose one.",
  ambient: "No ambience yet. Add a looping background sound.",
  effects: "No effects yet. Add a short sound.",
  scene: "No scenes yet. A scene layers ambient sounds into a room.",
  playlist: "No playlists yet. A playlist is a running order of music.",
};
const emptyText = computed(() => {
  const kind = soundboardUi.soundboardLibraryKind;
  // Composing is generative AI, so the line only offers it where the button is.
  return kind === "music" && !campaign.canGenerate ? "No tracks yet. Add one." : EMPTY_TEXT[kind];
});

function isOnPage(row: LibraryRow): boolean {
  return row.placement.kind === "sound" ? usedSoundIds.has(row.placement.id) : usedPlaylistIds.has(row.placement.id);
}

function isPlaying(row: LibraryRow): boolean {
  if (row.sound) return isAudible(row.sound);
  return row.playlist !== null && store.isPlaylistActive(row.playlist.id);
}

async function preview(row: LibraryRow) {
  if (row.sound) {
    toggleSound(row.sound);
    return;
  }
  const playlist = row.playlist;
  if (playlist === null) return;
  if (store.isPlaylistActive(playlist.id)) {
    store.stopPlaylist(playlist.playlist_type, playlist.id);
    return;
  }
  store.playPlaylist(playlist, await fetchTracks(playlist.id));
}

// ── Creating and editing ──────────────────────────────────────────────────

const { canCreate: canCreateSound } = useQuota("sounds");
const { canCreate: canCreatePlaylist } = useQuota("soundboard_playlists");
const soundPaywall = ref(false);
const playlistPaywall = ref(false);
const editorOpen = ref(false);
const editTarget = ref<SoundboardPlaylist | null>(null);
// By id, so the dialog reads the live cache row (artwork and trim write straight through).
const editSoundId = ref<string | null>(null);
const editSound = computed(() => (editSoundId.value === null ? null : (sounds.value ?? []).find((s) => s.id === editSoundId.value) ?? null));

function openAddSound() {
  if (!canCreateSound.value) {
    soundPaywall.value = true;
    return;
  }
  soundboardUi.addSoundDialogOpen = true;
}

function composeTrack() {
  openGenerator("music_track");
}

function openNewPlaylist() {
  if (!canCreatePlaylist.value) {
    playlistPaywall.value = true;
    return;
  }
  editTarget.value = null;
  editorOpen.value = true;
}

function openEdit(row: LibraryRow) {
  if (row.sound) {
    editSoundId.value = row.sound.id;
    return;
  }
  editTarget.value = row.playlist;
  editorOpen.value = true;
}

function closeEditor() {
  editorOpen.value = false;
  editTarget.value = null;
}
</script>
