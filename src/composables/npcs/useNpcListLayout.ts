import { useIsMobile } from "@/composables/useBreakpoint";
import { useListLayout, type ListLayoutContext } from "@/composables/useListLayout";
import { useAppUiStore } from "@/stores/ui/app";

/** At the table (a phone, or a running session) the list is read, not browsed. */
const TABLE: ListLayoutContext = { key: "table", default: "rows" };

/**
 * The NPC list's layout, for the header toggle and the list body alike: cards
 * while preparing on a wide screen, one line per NPC at the table. Each of the
 * two remembers its own choice.
 */
export function useNpcListLayout() {
  const isMobile = useIsMobile();
  const appUi = useAppUiStore();
  return useListLayout("npcs", "grid", () => (isMobile.value || appUi.sessionRunning ? TABLE : undefined));
}
