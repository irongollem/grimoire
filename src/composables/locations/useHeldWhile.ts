/**
 * Holds a piece of the Atlas's layout (the phone's sheet, the desk's details card, the tool in hand) out of the way
 * while a job on the map needs the whole map (Place all's ghosts, #1460 frames 11 and 30), and puts it back exactly
 * where the DM had it when the job ends. Inert while `enabled` says no.
 */
import { onScopeDispose, watch, type Ref } from "vue";

export function useHeldWhile<T>(busy: () => boolean, enabled: () => boolean, state: Ref<T>, held: (was: T) => T): void {
  let before: { value: T } | null = null;
  function restore(): void {
    if (before) state.value = before.value;
    before = null;
  }
  watch(busy, (on) => {
    if (on && enabled()) {
      before = { value: state.value };
      state.value = held(state.value);
    } else if (!on) restore();
    // At once too: a job asked for from the phone's place list is already running when the map mounts.
  }, { immediate: true });
  // The map is replaced (another place chosen) with the job still running: its stop was never reached, so the piece
  // is put back here or it stays out of the way for good.
  onScopeDispose(restore);
}
