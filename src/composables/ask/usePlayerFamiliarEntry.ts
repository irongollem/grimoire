/**
 * The player layout's side of the Familiar (#1449 round 6): whether its panel is mounted, `mod+j`, and shutting it where
 * the player rule does not hold, which also covers arriving with the DM's still open (playing a character at the AI
 * table).
 */
import { computed, watch } from "vue";
import { useCanOpenPlayerFamiliar } from "@/composables/ask/useFamiliarAccess";
import { useHotkeys } from "@/composables/useHotkeys";
import { useAskUiStore } from "@/stores/ui/ask";

export function usePlayerFamiliarEntry() {
  const ask = useAskUiStore();
  const canOpen = useCanOpenPlayerFamiliar();
  watch(canOpen, (allowed) => {
    if (!allowed) ask.closePanel();
  }, { immediate: true });
  useHotkeys([{ combo: "mod+j", description: "Open your Familiar", allowInTextEntry: true, handler: () => ask.openPanel() }], {
    layer: "global",
    enabled: canOpen,
  });
  /** The panel is mounted the first time it is opened, then kept. */
  return { mounted: computed(() => ask.everOpened && canOpen.value) };
}
