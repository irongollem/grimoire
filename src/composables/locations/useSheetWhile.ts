/**
 * Holds the phone's details sheet at its handle while a job on the map needs the whole map (Place all's ghosts to
 * drag, #1460 frame 30), and puts it back where the DM had it when the job ends. Inert off the phone.
 */
import { onScopeDispose, watch } from "vue";
import { useLocationsUiStore } from "@/stores/ui/locations";

export function useSheetWhile(busy: () => boolean, enabled: () => boolean): void {
  const ui = useLocationsUiStore();
  let before: typeof ui.atlasSheetHeight | null = null;
  watch(busy, (on) => {
    if (on && enabled()) {
      before = ui.atlasSheetHeight;
      ui.atlasSheetHeight = "handle";
    } else if (!on && before !== null) {
      ui.atlasSheetHeight = before;
      before = null;
    }
  });
  // The map is replaced (another place chosen) with the job still running: its stop was never reached, so the sheet
  // is put back here or it stays at its handle for good.
  onScopeDispose(() => {
    if (before !== null) ui.atlasSheetHeight = before;
    before = null;
  });
}
