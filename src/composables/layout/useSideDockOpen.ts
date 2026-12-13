import { computed, type ComputedRef } from "vue";
import { useAppUiStore } from "@/stores/ui/app";
import { useAskUiStore } from "@/stores/ui/ask";
import { useLookupUiStore } from "@/stores/ui/lookup";

/** Whether the side dock is showing any of its tabs: chat, the Familiar or Look up. */
export function useSideDockOpen(): ComputedRef<boolean> {
  const appUi = useAppUiStore();
  const ask = useAskUiStore();
  const lookup = useLookupUiStore();
  return computed(() => appUi.chatOpen || ask.open || lookup.open);
}
