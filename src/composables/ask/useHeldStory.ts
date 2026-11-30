/**
 * The import screen's side of "Turn this into my canon" (#1282) while another import is open. The campaign has one open
 * import at a time and the screen shows that one, so the paste step that would take the story is not there, and an offer
 * left in the store expires in a minute: the DM landed on an old review and the story was gone without a word. Held here
 * it is offered again when the paste step can take it.
 */
import { ref, watch } from "vue";
import { IMPORT_SCREEN_ID } from "@/lib/ask/askInterviewStory";
import { useAskPrefillStore, type AskPrefillOffer } from "@/stores/ui/askPrefill";

/** `importOpen`: whether the screen shows another import, rather than the source picker. */
export function useHeldStory(importOpen: () => boolean, openPaste: () => void) {
  const store = useAskPrefillStore();
  const held = ref<AskPrefillOffer | null>(null);

  watch(
    [() => store.pending[IMPORT_SCREEN_ID], importOpen],
    ([offered, open]) => {
      if (open) {
        if (offered) held.value = store.takeOffer(IMPORT_SCREEN_ID) ?? held.value;
        return;
      }
      if (held.value !== null) {
        // A newer offer replaces the held one rather than being replaced by it.
        if (!offered) store.offer(IMPORT_SCREEN_ID, held.value.text, held.value.inputs);
        held.value = null;
        openPaste();
      } else if (offered) openPaste();
    },
    { immediate: true },
  );

  return { held };
}
