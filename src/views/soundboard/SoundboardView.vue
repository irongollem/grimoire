<template>
  <ListPageLayout title="Soundboard" description="Your deck: lay it out, then lock it for play">
    <template #title-suffix>
      <ManualHelpLink page="soundboard" />
    </template>

    <template #actions>
      <!-- Board settings had exactly one way in: a muted status line at the
           bottom of the mixer drawer, which its own comment described as "a
           read-only echo, not a control". Three settings including remote-player
           sharing and the CarPlay direct-output fix were effectively hidden.
           It shows at every width: hidden below sm, a phone (the device the DM
           takes to the car) could only reach it through the deck's foldout. -->
      <AppButton
        variant="subtle"
        size="sm"
        :icon="IconSettings"
        aria-label="Board settings"
        tooltip="Board settings: triggers, sharing, output, controllers"
        @click="soundboardUi.soundboardSettingsOpen = true"
      />

      <!-- One deck, no modes: the lock is the only switch. A session locks it by itself; the DM's tap holds until the
           session state changes again. Locked, the layout cannot move; pads, keys and a controller play either way. -->
      <AppButton
        variant="subtle"
        size="sm"
        :class="locked ? 'border-deck-locked bg-deck-locked text-deck-locked-fg' : 'border-deck-editing bg-deck-editing text-deck-editing-fg'"
        :icon="locked ? IconLock : IconUnlock"
        :label="locked ? 'Locked · tap to edit' : 'Lock for play'"
        :aria-pressed="locked"
        data-deck-lock
        @click="deck.dispatch({ type: 'lock', locked: !locked })"
      />

      <DeckMixerPopover />

      <!-- The Songs page shows every shared playlist of the campaign at once, so its way in is here, beside the board,
           not only inside one playlist's editor. Shown once a music playlist is shared. A full page load in a new tab,
           so the page arrives with its own manifest and pins as Grimoire Songs (index.html). -->
      <AppButton
        v-if="sharesSongs"
        variant="subtle"
        size="sm"
        :icon="IconMusic"
        label="Songs"
        tooltip="Open the Songs page: what your players can play on their own phones"
        href="/songs"
        target="_blank"
      />

      <!-- Spotify connect/disconnect (only for the owner user) -->
      <template v-if="spotifyStore.isEnabled">
        <AppButton
          v-if="spotifyStore.isConnected"
          :variant="spotifyStore.isReady ? 'tinted' : 'subtle'"
          tone="success"
          emphasis="outline"
          size="sm"
          :aria-label="spotifyStore.isReady ? 'Spotify connected. Disconnect' : 'Connecting to Spotify'"
          :tooltip="spotifyStore.isReady ? 'Spotify connected. Click to disconnect' : 'Connecting to Spotify…'"
          :loading="!spotifyStore.isReady"
          @click="spotifyStore.isReady ? spotifyStore.disconnect() : undefined"
        >
          <!-- Slot, not `:icon`: BrandIcon takes a prop, and the mark must not be
               recoloured by the button's tone. -->
          <template #icon><BrandIcon name="spotify" class="h-4 w-4" /></template>
        </AppButton>
        <AppButton
          v-else
          variant="subtle"
          size="sm"
          aria-label="Connect your Spotify account"
          tooltip="Connect your Spotify account"
          @click="spotifyStore.connect()"
        >
          <template #icon><BrandIcon name="spotify" class="h-4 w-4" /></template>
        </AppButton>
      </template>

      <!-- Spotify uses a per-campaign Client ID. Without a Client ID the whole control
           vanished, so a DM on a campaign that has not been configured saw no
           trace of the feature and no way to find it. Point at the setting. -->
      <AppButton
        v-else-if="auth.isDM"
        variant="subtle"
        size="sm"
        aria-label="Set up Spotify"
        tooltip="Spotify needs a Client ID on this campaign before it can be connected"
        :to="{ name: 'campaign-settings', query: { tab: 'spotify' } }"
        class="border-dashed"
      >
        <template #icon><BrandIcon name="spotify" class="h-4 w-4 opacity-60" /></template>
      </AppButton>

    </template>

    <!-- What is audible and why leads the page: the first question a DM has. -->
    <DeckNowChips class="mt-1" />

    <AudioFormatNotice class="mt-3" />

    <!-- Spotify errors surface here too, not just in the widget: a connection
         failure the DM never sees is a connection failure they cannot fix. -->
    <SpotifyErrorBanner />

    <PaywallModal v-if="paywallMounted" v-model="showSoundPaywall" resource="sounds" />

    <div class="mt-3 min-w-0">
      <!-- Day one: nothing to place yet, so the starter scenes lead. -->
      <div v-if="showEmptyState" class="space-y-4">
        <StarterScenesCard />
        <EmptyState
          icon="music"
          title="No sounds yet"
          description="Add ambient tracks, music and effects, then lay them out on the deck."
          action-label="Add sound"
          @action="openAddSound()"
        />
      </div>

      <!-- The library and the deck. The library column never changes width or leaves, so nothing jumps; below lg it
           is a sheet. -->
      <div v-else class="flex min-w-0 items-start gap-5">
        <aside v-if="isWide" class="flex w-72 shrink-0 flex-col gap-3 2xl:w-80" aria-label="Library">
          <DeckLibraryPanel
            :used-sound-ids="usedSoundIds"
            :used-playlist-ids="usedPlaylistIds"
            :locked="locked"
            :target-label="targetLabel"
            :focus-sound-id="focusSoundId"
            @place="onPlace"
            @focused="focusSoundId = null"
          />
        </aside>

        <section class="relative flex min-w-0 flex-1 flex-col gap-3" :aria-label="deckLabel">
          <!-- Phone: the page on one row, the lanes and the library on the next, each wide enough for a thumb. -->
          <div v-if="isPhone" class="flex min-w-0 items-center gap-2">
            <SoundboardPagePicker
              :model-value="activePageId"
              :pages="pages ?? []"
              :pad-counts="padCounts"
              class="min-w-0 flex-1"
              @update:model-value="soundboardUi.soundboardActivePage = $event"
            />
            <SegmentedControl v-model="laneWindow" :options="LANE_WINDOWS" size="sm" aria-label="Lanes shown" />
          </div>

          <div v-else class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
            <div class="min-w-0 flex-1 basis-60 overflow-hidden">
              <SoundboardPageTabs
                :model-value="activePageId"
                :pages="pages ?? []"
                :pad-counts="padCounts"
                @update:model-value="soundboardUi.soundboardActivePage = $event"
                @pad-drop="onPadDropOnPage"
              />
            </div>
            <AppButton
              v-if="!isWide && !locked"
              variant="subtle"
              size="sm"
              :icon="IconList"
              label="Library"
              @click="libraryOpen = true"
            />
          </div>

          <div v-if="isPending || !activePageId" role="status" class="grid grid-cols-4 gap-2 md:grid-cols-8">
            <span class="sr-only">Loading…</span>
            <SkeletonBlock v-for="n in 16" :key="n" class="h-14 rounded-md" />
          </div>

          <template v-else>
            <!-- Sounds but no pads: the invitation the phone's "Build your deck" strip used to carry (#1437). -->
            <div
              v-if="showDeckInvite"
              class="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-dashed border-border bg-card px-4 py-3"
              data-testid="deck-invite"
            >
              <div class="min-w-0 flex-1 basis-56">
                <h3 class="text-label font-semibold text-foreground">Build your deck</h3>
                <p class="text-caption text-muted-foreground">Pin sounds to your deck to play them from any page.</p>
              </div>
              <AppButton
                v-if="!isWide && !locked"
                variant="primary"
                size="sm"
                :icon="IconList"
                label="Open library"
                data-testid="deck-invite-library"
                @click="libraryOpen = true"
              />
            </div>

            <!-- The frame says which state the deck is in: a solid oxblood rule while locked, a dashed gilt one while
                 editing, each with its tab. -->
            <div
              class="relative mt-3 border-3 px-3.5 pt-5 pb-3.5"
              :class="locked ? 'border-solid border-deck-locked bg-card' : 'border-dashed border-deck-editing bg-deck-editing/10'"
              :data-deck-frame="locked ? 'locked' : 'editing'"
            >
              <p
                class="absolute -top-3.5 left-3 max-w-[calc(100%-1.5rem)] truncate px-2.5 py-0.5 font-stat text-caption font-bold tracking-widest uppercase"
                :class="locked ? 'bg-deck-locked text-deck-locked-fg' : 'bg-deck-editing text-deck-editing-fg'"
              >
                {{ frameTab }}
              </p>
              <div class="flex min-w-0 items-start gap-3">
                <div class="relative min-w-0 flex-1">
                  <DeckGrid
                    :lanes="snapshot.lanes"
                    :cells="deckCells"
                    :rows="deckRows"
                    :lane-start="laneStart"
                    :lane-count="laneCount"
                    :size="isPhone ? 'md' : 'lg'"
                    :tool="snapshot.tool"
                    :editing="!locked"
                    :hold-to-edit="true"
                    :selected-pad-id="selectedPadId ?? undefined"
                    @press="deck.dispatch({ type: 'press', ...$event })"
                    @release="deck.dispatch({ type: 'release', ...$event })"
                    @keep="deck.dispatch({ type: 'keep', ...$event })"
                    @pad-volume="deck.dispatch({ type: 'padVolume', ...$event })"
                    @next-track="deck.dispatch({ type: 'nextTrack', ...$event })"
                    @keep-mix="deck.dispatch({ type: 'keepMix', padId: $event.padId })"
                    @select="onSelect"
                    @edit="onEdit"
                    @hold="onHold"
                    @lane-activate="onLaneActivate"
                    @drop="onDropOnSlot"
                  />
                  <template v-if="laneEditing !== null && activePageId && isWide && !locked">
                    <div class="fixed inset-0 z-20" aria-hidden="true" @click="laneEditing = null" />
                    <div
                      data-slip
                      class="absolute top-8 z-30 w-72 max-w-full bg-card p-3 shadow-lg"
                      :style="lanePopoverStyle"
                      role="dialog"
                      aria-label="Edit lane"
                      @keydown.esc="laneEditing = null"
                    >
                      <LaneEditor :page-id="activePageId" :lane-index="laneEditing" @close="laneEditing = null" />
                    </div>
                  </template>
                </div>
              </div>
            </div>
            <p v-if="!locked && !isPhone" class="max-w-prose text-caption text-muted-foreground">
              Drag a sound from the library onto a slot, or press + on its row to fill the slot you picked. Dropped on
              a pad that already has one, it becomes another take. Click a lane's name to rename it or set how it
              plays.
            </p>

            <!-- What is audible, and how loud and through what, right now. It works locked or not. -->
            <NowPlayingMix :compact="isPhone" />

            <!-- A phone has no library column: its way in sits at the foot, in thumb reach. -->
            <AppButton
              v-if="isPhone && !locked"
              variant="primary"
              size="lg"
              block
              :icon="IconList"
              label="Library"
              @click="libraryOpen = true"
            />
          </template>
        </section>
      </div>
    </div>

    <!-- The quill's editor, beside the pad. -->
    <PadQuickPopover
      v-if="quickPad !== null && isWide"
      :open="true"
      :pad-id="quickPad.padId"
      :pad-name="padNameOf(quickPad.padId)"
      :anchor="quickPad.anchor"
      @close="quickPad = null"
      @more="openFullSettings(quickPad.padId)"
    />
    <!-- Holding a pad on a touch screen; locked, only Volume and Sounds like. -->
    <PadHoldSheet
      v-if="heldPad !== null"
      :open="true"
      :pad-id="heldPad.padId"
      :pad-name="padNameOf(heldPad.padId)"
      :lane-name="laneNameOf(heldPad.lane)"
      :row="heldPad.row + 1"
      :limited="locked"
      @close="heldPad = null"
      @more="openFullSettings(heldPad.padId)"
    />
    <PadSettingsDialog
      v-if="fullSettingsPadId !== null"
      :open="true"
      :pad-id="fullSettingsPadId"
      :controls="soundboardUi.deckControls"
      @close="fullSettingsPadId = null"
    />

    <BoardSettingsDialog
      v-if="settingsMounted"
      :open="soundboardUi.soundboardSettingsOpen"
      @close="soundboardUi.soundboardSettingsOpen = false"
    />

    <!-- Below lg the library and the lane editor are sheets. -->
    <template v-if="!isWide">
      <MobileSheet v-model:open="libraryOpen" title="Library" show-until="lg">
        <DeckLibraryPanel
          :used-sound-ids="usedSoundIds"
          :used-playlist-ids="usedPlaylistIds"
          :locked="locked"
          :target-label="targetLabel"
          :can-drag="false"
          :focus-sound-id="focusSoundId"
          @place="onPlaceFromSheet"
          @focused="focusSoundId = null"
        />
      </MobileSheet>
      <MobileSheet v-model:open="laneSheetOpen" title="Lane" show-until="lg">
        <LaneEditor
          v-if="laneEditing !== null && activePageId"
          :page-id="activePageId"
          :lane-index="laneEditing"
          @close="laneEditing = null"
        />
      </MobileSheet>
    </template>

  </ListPageLayout>
</template>

<script setup lang="ts">
import { ref, computed, defineAsyncComponent, nextTick, watch, onMounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import { storeToRefs } from "pinia";
import { useLazyMount } from "@/composables/useLazyMount";
import { useAbove, useBelow } from "@/composables/useBreakpoint";
import { useHotkeys } from "@/composables/useHotkeys";
import { useToast } from "@/composables/useToast";
import { IconList, IconLock, IconMusic, IconSettings, IconUnlock } from "@/lib/icons";
import { emptyDeckCell, firstFreeSlot } from "@/lib/audio/deck/deckModel";
import { DECK_LANES } from "@/lib/audio/deck/deckSurface";
import { SOUND_QUERY } from "@/lib/audio/soundRoute";
import { useDeck } from "@/composables/soundboard/useDeck";
import { useAddTake, useCreatePad, useDeckPads, useMovePad } from "@/composables/soundboard/useDeckPads";
import { useSoundboardPages, useCreateSoundboardPage } from "@/composables/soundboard/useSoundboardPages";
import { useSounds } from "@/composables/soundboard/useSounds";
import { usePlaylists } from "@/composables/soundboard/useSoundboardPlaylists";
import { useQuota } from "@/composables/billing/useQuota";
import { useSpotifyStore } from "@/stores/spotify";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import { useSoundboardUiStore } from "@/stores/ui/soundboard";
import AudioFormatNotice from "@/components/common/feedback/AudioFormatNotice.vue";
import ListPageLayout from "@/components/common/list/ListPageLayout.vue";
import ManualHelpLink from "@/components/common/ManualHelpLink.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import MobileSheet from "@/components/common/overlays/MobileSheet.vue";
import SkeletonBlock from "@/components/common/feedback/SkeletonBlock.vue";
import EmptyState from "@/components/common/feedback/EmptyState.vue";
import StarterScenesCard from "@/components/soundboard/StarterScenesCard.vue";
import SpotifyErrorBanner from "@/components/soundboard/SpotifyErrorBanner.vue";
import SoundboardPageTabs from "@/components/soundboard/SoundboardPageTabs.vue";
import SoundboardPagePicker from "@/components/soundboard/SoundboardPagePicker.vue";
import BrandIcon from "@/components/brand/BrandIcon.vue";
import DeckMixerPopover from "@/components/soundboard/deck/DeckMixerPopover.vue";
import DeckGrid from "@/components/soundboard/deck/DeckGrid.vue";
import NowPlayingMix from "@/components/soundboard/NowPlayingMix.vue";
import PadQuickPopover from "@/components/soundboard/builder/PadQuickPopover.vue";
import PadHoldSheet from "@/components/soundboard/builder/PadHoldSheet.vue";
import DeckNowChips from "@/components/soundboard/deck/DeckNowChips.vue";
import DeckLibraryPanel from "@/components/soundboard/builder/DeckLibraryPanel.vue";
import LaneEditor from "@/components/soundboard/builder/LaneEditor.vue";
import { useBarCreate } from "@/composables/useBarCreate";

// Shown on demand, so neither rides in the page's chunk. The dialogs mount
// through a latch so they keep their state once closed.
const PaywallModal = defineAsyncComponent(() => import("@/components/common/overlays/PaywallModal.vue"));
const BoardSettingsDialog = defineAsyncComponent(() => import("@/components/soundboard/BoardSettingsDialog.vue"));
const PadSettingsDialog = defineAsyncComponent(() => import("@/components/soundboard/builder/PadSettingsDialog.vue"));

const PAD_TYPE = "application/x-grimoire-pad";
const SOUND_TYPE = "application/x-grimoire-sound";
const PLAYLIST_TYPE = "application/x-grimoire-playlist";
/** Always room to grow into while editing: the deck never looks finished. */
const MIN_EDIT_ROWS = 4;
const LANE_WINDOWS = [
  { value: 0, label: "1–4" },
  { value: 4, label: "5–8" },
] as const;

const route = useRoute();
const router = useRouter();
const toast = useToast();
const deck = useDeck();
const soundboardUi = useSoundboardUiStore();
const spotifyStore = useSpotifyStore();
const auth = useAuthStore();
const { activeCampaignId } = storeToRefs(useCampaignStore());
const { canCreate: canCreateSound } = useQuota("sounds");

const showSoundPaywall = ref(false);
const paywallMounted = useLazyMount(showSoundPaywall);
const settingsMounted = useLazyMount(computed(() => soundboardUi.soundboardSettingsOpen));

onMounted(() => spotifyStore.initSDK());

const { data: sounds, isPending: soundsPending } = useSounds();
const { data: playlists } = usePlaylists();
const sharesSongs = computed(() => playlists.value?.some((p) => p.players_can_listen && p.playlist_type === "music") === true);
const { data: pages, isSuccess: pagesReady } = useSoundboardPages();
const { data: padRows, isPending: padsPending } = useDeckPads();
const { mutate: createPage } = useCreateSoundboardPage();
const { mutate: createPad } = useCreatePad();
const { mutate: movePad } = useMovePad();
const { mutate: addTake } = useAddTake();

const snapshot = deck.snapshot;
const activePageId = deck.activePageId;
const isPending = computed(() => soundsPending.value || padsPending.value);

const isWide = useAbove("lg");
const isPhone = useBelow("md");

// ── The page exists ──────────────────────────────────────────────────────
// The migration laid every existing board out on pages, so a campaign with
// none is a new one: it gets a single "Main" and nothing else.
const mainRequested = ref(false);
watch(
  [pagesReady, pages, activeCampaignId],
  ([ready, list, campaignId]) => {
    if (!ready || mainRequested.value || campaignId === null || list === undefined) return;
    if (list.length === 0) {
      mainRequested.value = true;
      createPage({ name: "Main", sort_order: 0 }, { onSuccess: (page) => (soundboardUi.soundboardActivePage = page.id) });
    }
  },
  { immediate: true },
);

// ── The lock ────────────────────────────────────────────────────────────
// One deck, no modes. The controller owns the lock so the dock, keys and MIDI agree on it.
const locked = deck.locked;
// A phone has no keys and no quill (a hold edits there), and its tab must fit a phone's width (PhoneDeck artboard).
const frameTab = computed(() => {
  if (isPhone.value) return locked.value ? "Live · layout locked" : "Editing · hold a pad to change it";
  return locked.value
    ? "Live · pads, keys and controller play; layout is locked"
    : "Editing · the quill changes a pad, + fills a slot";
});

const deckLabel = computed(() => {
  const page = (pages.value ?? []).find((p) => p.id === activePageId.value);
  return page === undefined ? "Deck" : `Deck: page ${page.name}`;
});

// ── What is on the deck ──────────────────────────────────────────────────

const allPads = computed(() => (padRows.value === undefined ? [] : padRows.value));
const pagePadInfos = computed(() => deck.pagePads.value);

const usedSoundIds = computed(() => new Set(allPads.value.flatMap((pad) => pad.takes.map((take) => take.sound_id))));
const usedPlaylistIds = computed(() => {
  const ids = new Set<string>();
  for (const pad of allPads.value) if (pad.playlist_id !== null) ids.add(pad.playlist_id);
  return ids;
});
const padCounts = computed(() => {
  const counts: Record<string, number> = {};
  for (const pad of allPads.value) counts[pad.page_id] = (counts[pad.page_id] ?? 0) + 1;
  return counts;
});

const showEmptyState = computed(
  () => !isPending.value && (sounds.value ?? []).length === 0 && allPads.value.length === 0,
);

/** Sounds to pin but nothing pinned: zero sounds keeps the day-one state above. */
const showDeckInvite = computed(
  () => !isPending.value && (sounds.value ?? []).length > 0 && allPads.value.length === 0,
);

// Locked, the deck is the snapshot as it is. Editing, empty rows wait beneath the lowest pad so there is somewhere to
// put the next one. A guest stays visible (it is audio playing, and pressing it stops it); its slot is still free to
// drop on, since `padAtSlot` sees only real pads.
const deckRows = computed(() => (locked.value ? snapshot.value.rows : Math.max(MIN_EDIT_ROWS, snapshot.value.rows + 1)));
const deckCells = computed(() => {
  const cells = [...snapshot.value.cells];
  const have = new Set(cells.map((c) => `${c.lane}:${c.row}`));
  for (let row = 0; row < deckRows.value; row++) {
    for (let lane = 0; lane < DECK_LANES; lane++) {
      if (!have.has(`${lane}:${row}`)) cells.push(emptyDeckCell(lane, row));
    }
  }
  return cells;
});

const laneWindow = ref<0 | 4>(0);
const laneStart = computed(() => (isPhone.value ? laneWindow.value : 0));
const laneCount = computed(() => (isPhone.value ? 4 : undefined));

// ── Selection ────────────────────────────────────────────────────────────

const selectedPadId = ref<string | null>(null);
const selectedSlot = ref<{ lane: number; row: number } | null>(null);

function padAtSlot(lane: number, row: number) {
  return pagePadInfos.value.find((info) => info.pad.lane === lane && info.pad.grid_row === row) ?? null;
}

/** Where a library row's + lands, said to the DM on a phone: the picked empty slot, if there is one. */
const targetLabel = computed(() => {
  const slot = selectedSlot.value;
  if (slot === null || padAtSlot(slot.lane, slot.row) !== null) return null;
  return `${laneNameOf(slot.lane)}, row ${slot.row + 1}`;
});

function laneNameOf(lane: number): string {
  const view = snapshot.value.lanes[lane];
  return view === undefined ? `Lane ${lane + 1}` : view.name;
}

/** The name the pad shows (its own, else its sound's or playlist's), as the snapshot already worked it out. */
function padNameOf(padId: string): string {
  const cell = snapshot.value.cells.find((c) => c.padId === padId);
  return cell === undefined ? "Pad" : cell.name;
}

function onSelect({ lane, row, padId }: { lane: number; row: number; padId: string | null }) {
  if (locked.value) return;
  if (padId === null) {
    selectedSlot.value = { lane, row };
    selectedPadId.value = null;
    // Below lg the library is a sheet, and a phone cannot drag into the deck: tapping
    // an empty slot opens the library on it, so the next tap on a row places it there.
    if (!isWide.value) libraryOpen.value = true;
  } else {
    selectedSlot.value = null;
    selectedPadId.value = padId;
  }
}

// ── The quick editor and the hold sheet ─────────────────────────────────

/** The quill's popover: which pad, and the element it sits beside. */
const quickPad = ref<{ padId: string; anchor: HTMLElement } | null>(null);
/** The phone's hold sheet. */
const heldPad = ref<{ padId: string; lane: number; row: number } | null>(null);
/** "Takes, fades, name…": the whole of a pad's settings. */
const fullSettingsPadId = ref<string | null>(null);

function onEdit({ padId, anchor }: { padId: string; anchor: HTMLElement }) {
  selectedSlot.value = null;
  selectedPadId.value = padId;
  if (isWide.value) quickPad.value = { padId, anchor };
  else openHoldSheet(padId);
}

function onHold({ lane, row, padId }: { lane: number; row: number; padId: string }) {
  heldPad.value = { padId, lane, row };
}

function openHoldSheet(padId: string) {
  const pad = allPads.value.find((p) => p.id === padId);
  if (pad !== undefined) heldPad.value = { padId, lane: pad.lane, row: pad.grid_row };
}

function openFullSettings(padId: string) {
  quickPad.value = null;
  heldPad.value = null;
  fullSettingsPadId.value = padId;
}

/** The pad's own element, to hang the quick editor beside. */
function padElement(padId: string): HTMLElement | null {
  const pad = allPads.value.find((p) => p.id === padId);
  if (pad === undefined) return null;
  const el = document.querySelector(`[data-cell="${pad.lane}:${pad.grid_row}"]`);
  return el instanceof HTMLElement ? el : null;
}

/** Open a pad's quick editor from outside the grid (?pad=, the Edit tool): unlock, go to its page, open it. */
async function focusPad(padId: string): Promise<boolean> {
  const pad = allPads.value.find((p) => p.id === padId);
  if (pad === undefined) return false;
  if (locked.value) deck.dispatch({ type: "lock", locked: false });
  soundboardUi.soundboardActivePage = pad.page_id;
  selectedSlot.value = null;
  selectedPadId.value = padId;
  if (!isWide.value) {
    openHoldSheet(padId);
    return true;
  }
  // The page may just have changed: wait for its pads to render before anchoring.
  await nextTick();
  const anchor = padElement(padId);
  if (anchor !== null) quickPad.value = { padId, anchor };
  return true;
}

// ?pad=<id> is how the dock's Edit tool lands here. Applied once per value, so
// a refetch cannot reselect a pad the DM has since closed.
let appliedParam: string | null = null;
watch(
  [() => route.query.pad, allPads],
  ([param]) => {
    if (typeof param !== "string") {
      appliedParam = null;
      return;
    }
    if (param === appliedParam) return;
    if (allPads.value.some((p) => p.id === param)) {
      appliedParam = param;
      void focusPad(param);
    }
  },
  { immediate: true },
);
watch(selectedPadId, (id) => {
  if (id !== null) appliedParam = id;
  const current = typeof route.query.pad === "string" ? route.query.pad : null;
  if (current === id) return;
  // replace, not push: selecting pads is not navigation.
  void router.replace({ query: { ...route.query, pad: id === null ? undefined : id } });
});

// The Edit tool pressed on this page asks the same thing as ?pad=.
watch(
  () => deck.editRequest.value,
  (request) => {
    if (request === null) return;
    void focusPad(request.padId);
    deck.clearEditRequest();
  },
  { immediate: true },
);

// A selection that no longer points at anything goes away.
watch([allPads, activePageId], () => {
  if (selectedPadId.value === null) {
    if (selectedSlot.value !== null && padAtSlot(selectedSlot.value.lane, selectedSlot.value.row) !== null) selectedSlot.value = null;
    return;
  }
  const pad = allPads.value.find((p) => p.id === selectedPadId.value);
  if (pad === undefined || (activePageId.value !== null && pad.page_id !== activePageId.value)) selectedPadId.value = null;
});
watch(activePageId, () => (selectedSlot.value = null));
// A pad removed from the quick editor or the sheet takes its editor with it.
watch(allPads, (list) => {
  if (quickPad.value !== null && !list.some((p) => p.id === quickPad.value?.padId)) quickPad.value = null;
  if (heldPad.value !== null && !list.some((p) => p.id === heldPad.value?.padId)) heldPad.value = null;
});
// Locking puts the layout away: no selection, no lane editor, no quill. A hold sheet stays (it narrows itself).
watch(locked, (isLocked) => {
  if (!isLocked) return;
  selectedPadId.value = null;
  selectedSlot.value = null;
  laneEditing.value = null;
  quickPad.value = null;
});

// ── Placing ─────────────────────────────────────────────────────────────

type LibraryItem = { kind: "sound"; id: string } | { kind: "playlist"; id: string };

function placeAt(lane: number, row: number, item: LibraryItem, thenSelect: boolean) {
  const pageId = activePageId.value;
  if (pageId === null) return;
  createPad(
    item.kind === "sound"
      ? { pad: { page_id: pageId, lane, grid_row: row }, soundIds: [item.id] }
      : { pad: { page_id: pageId, lane, grid_row: row, playlist_id: item.id } },
    {
      onSuccess: (pad) => {
        if (thenSelect) onSelect({ lane, row, padId: pad.id });
      },
      onError: (e) => toast.error(toast.fromError(e, "Could not put that on the deck.")),
    },
  );
}

/** A row's +: into the picked empty slot, else the page's next free slot (row by row, left to right). */
function onPlace(item: LibraryItem) {
  if (locked.value) return;
  // A picked slot that has since been filled is already unpicked (the selection watch below).
  const slot = selectedSlot.value;
  if (slot !== null) {
    placeAt(slot.lane, slot.row, item, true);
    return;
  }
  const pageId = activePageId.value;
  if (pageId === null) return;
  const target = nextFreeSlot(allPads.value.filter((p) => p.page_id === pageId));
  placeAt(target.lane, target.row, item, true);
}

function nextFreeSlot(pads: readonly { lane: number; grid_row: number }[]): { lane: number; row: number } {
  const taken = new Set(pads.map((p) => `${p.lane}:${p.grid_row}`));
  for (let row = 0; ; row++) {
    for (let lane = 0; lane < DECK_LANES; lane++) if (!taken.has(`${lane}:${row}`)) return { lane, row };
  }
}

const libraryOpen = ref(false);
function onPlaceFromSheet(item: LibraryItem) {
  onPlace(item);
  libraryOpen.value = false;
}

// ?sound=<id> is where a sound with no page of its own is shown (`soundInLibraryRoute`): a track the Familiar just
// made. The library opens on it (the column, or the sheet on a phone); the panel takes it from there. The param is
// spent at once, so the same link pressed again (the DM already on the board) is a fresh change of route.
const focusSoundId = ref<string | null>(null);
watch(
  () => route.query[SOUND_QUERY],
  (param) => {
    if (typeof param !== "string" || param === "") return;
    focusSoundId.value = param;
    if (!isWide.value) libraryOpen.value = true;
    void router.replace({ query: { ...route.query, [SOUND_QUERY]: undefined } });
  },
  { immediate: true },
);

function onDropOnSlot({ lane, row, event }: { lane: number; row: number; event: DragEvent }) {
  const pageId = activePageId.value;
  const data = event.dataTransfer;
  // Locked, the layout does not move, whatever was dragged in.
  if (locked.value || pageId === null || data === null) return;
  const occupant = padAtSlot(lane, row);
  const padId = data.getData(PAD_TYPE);
  const soundId = data.getData(SOUND_TYPE);
  const playlistId = data.getData(PLAYLIST_TYPE);

  if (padId !== "") {
    if (occupant?.pad.id === padId) return;
    // The RPC swaps with whatever sits there, in one transaction.
    movePad({ padId, pageId, lane, row }, { onError: (e) => toast.error(toast.fromError(e, "Could not move that pad.")) });
    return;
  }
  if (soundId !== "") {
    if (occupant === null) return placeAt(lane, row, { kind: "sound", id: soundId }, false);
    if (occupant.kind !== "sound") {
      toast.error(`That slot holds a ${occupant.kind}; drop on an empty slot`);
      return;
    }
    if (occupant.pad.takes.some((take) => take.sound_id === soundId)) return;
    addTake({ padId: occupant.pad.id, soundId }, { onError: (e) => toast.error(toast.fromError(e, "Could not add that take.")) });
    return;
  }
  if (playlistId !== "") {
    if (occupant !== null) {
      toast.error("That slot is taken; drop on an empty slot");
      return;
    }
    placeAt(lane, row, { kind: "playlist", id: playlistId }, false);
  }
}

/** A pad dropped on a page tab goes to that page's first free slot in its own lane. */
function onPadDropOnPage({ pageId, padId }: { pageId: string; padId: string }) {
  if (locked.value) return;
  const pad = allPads.value.find((p) => p.id === padId);
  if (pad === undefined || pad.page_id === pageId) return;
  const target = firstFreeSlot(allPads.value.filter((p) => p.page_id === pageId), pad.lane);
  movePad(
    { padId, pageId, lane: target.lane, row: target.row },
    { onError: (e) => toast.error(toast.fromError(e, "Could not move that pad.")) },
  );
}

// ── Lanes ───────────────────────────────────────────────────────────────

const laneEditing = ref<number | null>(null);
function onLaneActivate(index: number) {
  if (locked.value) return;
  laneEditing.value = laneEditing.value === index ? null : index;
}
// Hangs under its header: left-aligned on the left half, right-aligned on the right.
const lanePopoverStyle = computed(() => {
  const index = laneEditing.value;
  if (index === null) return {};
  const shown = DECK_LANES;
  return index < shown / 2
    ? { left: `${(index / shown) * 100}%` }
    : { right: `${((shown - 1 - index) / shown) * 100}%` };
});

// ── Sheets (below lg) ───────────────────────────────────────────────────

const laneSheetOpen = computed({
  get: () => !isWide.value && laneEditing.value !== null,
  set: (open) => {
    if (!open) laneEditing.value = null;
  },
});

// ── Keys ────────────────────────────────────────────────────────────────
// The deck's own keys work everywhere, locked or not. Space belongs to this page, and only
// while locked for play: while editing it should not stop the room.

/** A focused button already answers to Space; firing the transport too would be two acts in one press. */
function focusIsOnAControl(): boolean {
  const el = document.activeElement;
  if (!(el instanceof HTMLElement)) return false;
  return el.tagName === "BUTTON" || el.tagName === "A" || el.getAttribute("role") === "button";
}
useHotkeys(
  [
    {
      combo: "space",
      description: "Pause or resume everything",
      handler: () => {
        if (focusIsOnAControl()) return;
        deck.dispatch({ type: "pauseAll" });
      },
    },
  ],
  { layer: "page", enabled: () => locked.value },
);

// ── Add sound ───────────────────────────────────────────────────────────
// The dialog is mounted app-wide (DefaultLayout); its Generate button opens the track's card in the Familiar.
function openAddSound() {
  if (!canCreateSound.value) {
    showSoundPaywall.value = true;
    return;
  }
  soundboardUi.addSoundDialogOpen = true;
}

// The page has no header "New" button; the bottom bar's "+" adds a sound.
useBarCreate({ label: "New Sound", run: openAddSound });
</script>
