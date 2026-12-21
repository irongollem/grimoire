import { watch, type MaybeRefOrGetter, toValue } from "vue";
import { useLocationsUiStore } from "@/stores/ui/locations";

/**
 * The Here tab's "N not on the map" button (#1460, frame 03) asks, through the UI store, to see the strip of places
 * still to be put on the map of a place; the table reveals it when that place is the one on the table and has such a
 * strip. The Pins tool is not touched. The request is always cleared, so a refused one does not fire later when the DM
 * moves to that place.
 */
export function useAtlasStripRequest(options: {
  placeId: MaybeRefOrGetter<string | null | undefined>;
  hasStrip: MaybeRefOrGetter<boolean>;
  reveal: () => void;
}): void {
  const ui = useLocationsUiStore();
  watch(
    () => ui.atlasStripFor,
    (asked) => {
      if (asked === null) return;
      ui.atlasStripFor = null;
      if (asked === toValue(options.placeId) && toValue(options.hasStrip)) options.reveal();
    },
    { immediate: true, flush: "post" },
  );
}
