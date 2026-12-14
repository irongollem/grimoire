// Soundboard filters, deck size, mixer, Add Sound dialog, settings, starter-scene offer.
import { defineStore } from "pinia";
import { ref, computed } from "vue";
import { useStorage } from "@vueuse/core";
import type { DeckControls, DeckSize } from "@/lib/audio/deck/deckSurface";
import { safeLocalStorage } from "@/lib/safeLocalStorage";

export type LibraryKind = "all" | "music" | "ambient" | "effects" | "scene" | "playlist";

export const useSoundboardUiStore = defineStore("ui:soundboard", () => {
  // Soundboard UI state
  // The deck library's one filter row: what it lists. Tracks, Ambience and Effects are sounds by category, Scenes
  // are ambient playlists, Playlists are music playlists.
  const soundboardLibraryKind = ref<LibraryKind>("all");
  const soundboardSearchQuery = ref("");
  // null = "All" virtual tab; string = specific page ID
  const soundboardActivePage = ref<string | null>(null);
  const soundboardHasActiveFilters = computed(
    () => soundboardLibraryKind.value !== "all" || soundboardSearchQuery.value !== "",
  );

  function resetSoundboardFilters() {
    soundboardLibraryKind.value = "all";
    soundboardSearchQuery.value = "";
  }

  // The Add Sound dialog, mounted app-wide in DefaultLayout so the board and the deck library open the same one.
  // A new sound lands in the library; a pad puts it on a page.
  const addSoundDialogOpen = ref(false);

  // Board settings. Lives here rather than inside the mixer because the mixer is
  // only mounted while its drawer is open, and the dialog now has an entry point
  // in the page header too — the mixer's status row used to be the only way in,
  // a muted line its own comment called "a read-only echo, not a control".
  const soundboardSettingsOpen = ref(false);

  // ── The deck (#1136) ──────────────────────────────────────────────────────
  // How much of the screen the docked deck takes. Per device on purpose: the
  // laptop can keep the deck open while the phone keeps it tucked.
  const deckSize = useStorage<DeckSize>("grimoire_deck_size", "row", safeLocalStorage());

  // The deck during a fight (#1437): null outside the run screen; 'closed' (the
  // tucked handle) or 'open' (the drawer) while it runs. The run screen sets it
  // on mount and clears it on unmount. A plain ref on purpose, never saved: a
  // fight's open and close must not write `deckSize`, which is the DM's
  // per-device choice for every other page.
  const deckDuringFight = ref<null | "closed" | "open">(null);

  // Simple or Full; null until settled. New DMs get Simple and anyone who
  // already had sounds when the deck first loaded gets Full, so an existing
  // board does not lose the controls it had. Settled ONCE and remembered: a new
  // DM adding their first sound must not see the deck change under them.
  const deckControlsChoice = useStorage<DeckControls | null>("grimoire_deck_controls", null, safeLocalStorage(), {
    serializer: {
      read: (raw: string): DeckControls | null => (raw === "simple" || raw === "full" ? raw : null),
      write: (value: DeckControls | null): string => (value === null ? "" : value),
    },
  });
  const deckControls = computed<DeckControls>(() => deckControlsChoice.value ?? "simple");

  /** Call once the sounds are loaded; it only decides when nothing is decided yet. */
  function settleDeckControls(hadSounds: boolean): void {
    if (deckControlsChoice.value === null) deckControlsChoice.value = hadSounds ? "full" : "simple";
  }

  function setDeckControls(value: DeckControls): void {
    deckControlsChoice.value = value;
  }

  // Peek: from Tucked or Row, reaching for the deck opens it to Deck size over
  // the page for a moment. The DM can switch it off.
  const deckPeekEnabled = useStorage<boolean>("grimoire_deck_peek", true, safeLocalStorage());
  // Bumped when something outside the deck wants it seen (audio that started on
  // its own); the dock peeks open on each bump. A counter, not a flag, so two
  // requests in a row are two peeks.
  const deckPeekSignal = ref(0);
  function requestDeckPeek(): void {
    deckPeekSignal.value += 1;
  }

  // Soundboard starter-scene offer (StarterScenesCard). A DM who has decided
  // against the ready-made scenes should not be offered them on every visit.
  // Per campaign: the scenes are added to one campaign, so declining them in
  // one says nothing about the next.
  const dismissedStarterSceneOffers = useStorage<Record<string, boolean>>(
    "grimoire:starter-scenes-dismissed",
    {},
    safeLocalStorage(),
  );

  function isStarterSceneOfferDismissed(campaignId: string): boolean {
    return dismissedStarterSceneOffers.value[campaignId] === true;
  }

  function dismissStarterSceneOffer(campaignId: string) {
    dismissedStarterSceneOffers.value = { ...dismissedStarterSceneOffers.value, [campaignId]: true };
  }

  return {
    isStarterSceneOfferDismissed,
    dismissStarterSceneOffer,
    soundboardLibraryKind,
    soundboardSearchQuery,
    soundboardActivePage,
    soundboardHasActiveFilters,
    resetSoundboardFilters,
    addSoundDialogOpen,
    soundboardSettingsOpen,
    deckSize,
    deckDuringFight,
    deckControls,
    settleDeckControls,
    setDeckControls,
    deckPeekEnabled,
    deckPeekSignal,
    requestDeckPeek,
  };
});
