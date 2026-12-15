// Module-level state is intentional: the sidebar draws it and the layout's hotkey toggles it, so both must see one value.
import { computed, ref } from "vue";
import { useBelow } from "@/composables/useBreakpoint";
import { safeLocalStorage } from "@/lib/safeLocalStorage";

const FOLD_KEY = "grimoire_player_sidebar_folded";

function readSaved(): boolean | null {
  const raw = safeLocalStorage().getItem(FOLD_KEY);
  return raw === null ? null : raw === "1";
}

const saved = ref(readSaved());

/** Whether the player sidebar is folded to its glyph rail (#1437 y5): the player's own choice, else folded below 64rem. */
export function useSidebarFold() {
  const narrow = useBelow("lg");
  const folded = computed(() => saved.value ?? narrow.value);

  function toggle() {
    saved.value = !folded.value;
    try {
      safeLocalStorage().setItem(FOLD_KEY, saved.value ? "1" : "0");
    } catch {
      // Storage full: the choice holds for this session only.
    }
  }

  return { folded, toggle };
}
