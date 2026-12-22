/**
 * The two floating cards of the Atlas (#1460, design 13, frames 03 to 05): which may be open together, what the side
 * dock and the writing card do to them, and the part of the map they leave free. Below `lg` the cards are the page
 * itself, so none of the folding applies there; the details are a bottom sheet and the map aims above it.
 */
import { computed, watch } from "vue";
import { useBelow, useIsBarNav } from "@/composables/useBreakpoint";
import { useSideDockOpen } from "@/composables/layout/useSideDockOpen";
import {
  bothCardsFit,
  CARD_GAP,
  DETAILS_CARD_WIDTH,
  freeInsets,
  phoneFreeInsets,
  placesCardWidth,
  type AtlasTab,
} from "@/lib/locations/atlasCards";
import type { Insets } from "@/lib/locations/mapPose";
import { useLocationsUiStore } from "@/stores/ui/locations";

export function useAtlasCards(options: {
  /** The screen's own width; 0 until it is measured. */
  width: () => number;
  tab: () => AtlasTab;
  editing: () => boolean;
  /** False when there is no place for the details card to be about. */
  hasDetails?: () => boolean;
  /** Below `lg`: how tall the details sheet stands over the map right now, in px (0 with no sheet). */
  sheetPx?: () => number;
  /** False on a layout with no chat tab on the right edge (the player's). */
  hasChatTab?: boolean;
}) {
  const ui = useLocationsUiStore();
  const belowLg = useBelow("lg");
  const isBarNav = useIsBarNav();
  const dockOpen = useSideDockOpen();

  const fits = computed(() => (options.width() > 0 ? bothCardsFit(options.width()) : null));
  /** The chat tab hides under the bottom bar, and while the dock is open. */
  const chatTab = computed(() => (options.hasChatTab ?? true) && !isBarNav.value && !dockOpen.value);
  const detailsWidth = computed(() =>
    (options.editing() ? ui.atlasWritingWide : ui.atlasDetailsWide) ? DETAILS_CARD_WIDTH.wide : DETAILS_CARD_WIDTH.narrow,
  );

  const openPlaces = () => ui.openAtlasCard("places", belowLg.value || fits.value === true);
  const openDetails = () => ui.openAtlasCard("details", belowLg.value || fits.value === true);

  watch(
    fits,
    (value) => {
      if (value !== false || belowLg.value || !ui.atlasPlacesOpen || !ui.atlasDetailsOpen) return;
      // Places gives way, except while it holds the notice boards the address asked for.
      if (options.tab() === "notice-boards") ui.atlasDetailsOpen = false;
      else ui.atlasPlacesOpen = false;
    },
    { immediate: true },
  );

  watch(
    dockOpen,
    (open) => {
      if (open && !belowLg.value) ui.atlasDetailsOpen = false;
    },
    { immediate: true },
  );

  // The boards take the wide card, so the details fold to their slip (frame 26) and come back with Places.
  let openBeforeBoards: boolean | null = null;
  watch(
    () => options.tab() === "notice-boards",
    (boards) => {
      if (belowLg.value) return;
      if (boards) {
        openBeforeBoards = ui.atlasDetailsOpen;
        ui.atlasDetailsOpen = false;
      } else if (openBeforeBoards !== null) {
        if (openBeforeBoards && !dockOpen.value) openDetails();
        openBeforeBoards = null;
      }
    },
    { immediate: true },
  );

  // Writing opens the details card wide and folds places, leaving the map beside the page (frame 04). "Narrower" and
  // the Places slip are the DM's to press; leaving brings places back.
  let placesBefore = false;
  watch(
    options.editing,
    (editing) => {
      if (editing) {
        openDetails();
        ui.atlasWritingWide = true;
        placesBefore = !belowLg.value && ui.atlasPlacesOpen;
        if (placesBefore) ui.atlasPlacesOpen = false;
      } else if (placesBefore) {
        placesBefore = false;
        openPlaces();
      }
    },
    { immediate: true },
  );

  const free = computed<Insets>(() => {
    if (belowLg.value) return phoneFreeInsets(options.hasDetails?.() === false ? 0 : (options.sheetPx?.() ?? 0));
    return freeInsets({
      placesOpen: ui.atlasPlacesOpen,
      placesWidth: placesCardWidth(options.tab(), ui.atlasPlacesWidth),
      detailsOpen: ui.atlasDetailsOpen && (options.hasDetails?.() ?? true),
      detailsWidth: detailsWidth.value,
      chatTab: chatTab.value,
      top: CARD_GAP,
      bottom: CARD_GAP,
    });
  });

  return { belowLg, chatTab, free, openPlaces, openDetails };
}
