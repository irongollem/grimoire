// Module-level state is intentional: the sidebar draws it and the layout's hotkey toggles it, so both must see one value.
import { computed, ref } from "vue";
import { useRoute } from "vue-router";
import { dmNavEditing } from "@/composables/nav/dmNavEditing";
import { useBelow } from "@/composables/useBreakpoint";
import { safeLocalStorage } from "@/lib/safeLocalStorage";
import { sidebarPage } from "@/lib/sidebarPage";
import { useAuthStore } from "@/stores/auth";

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

const DM_FOLD_KEY = "grimoire:dm-sidebar-fold";

/** The DM's saved choice per page (`sidebarPage`). A page with no entry opens as that page does by default. */
type DmFolds = Record<string, boolean>;

function readDmFolds(key: string): DmFolds {
  try {
    const parsed: unknown = JSON.parse(safeLocalStorage().getItem(key) ?? "null");
    if (typeof parsed !== "object" || parsed === null) return {};
    return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean"));
  } catch {
    return {};
  }
}

const writtenDm = ref<Record<string, DmFolds>>({});

// Another tab folded a page: take its copy rather than overwrite it with ours on the next toggle.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === null) writtenDm.value = {};
    else if (event.key.startsWith(`${DM_FOLD_KEY}:`)) writtenDm.value = { ...writtenDm.value, [event.key]: readDmFolds(event.key) };
  });
}

/** Whether the DM sidebar is the 64px rail on the current page (#1437). Kept per account. */
export function useDmSidebarFold() {
  const route = useRoute();
  const auth = useAuthStore();
  const storageKey = computed(() => (auth.user ? `${DM_FOLD_KEY}:${auth.user.id}` : null));
  const folds = computed<DmFolds>(() => {
    const key = storageKey.value;
    return key ? (writtenDm.value[key] ?? readDmFolds(key)) : {};
  });
  const page = computed(() => sidebarPage(route.path, String(route.name ?? route.path)));
  const savedFolded = computed(() => folds.value[page.value.key] ?? page.value.startsFolded);
  // Editing the sidebar shows it full without saving an unfold: the fold returns when editing ends.
  const folded = computed(() => !dmNavEditing.value && savedFolded.value);

  function toggle() {
    const key = storageKey.value;
    if (!key) return;
    const next = { ...folds.value, [page.value.key]: !savedFolded.value };
    writtenDm.value = { ...writtenDm.value, [key]: next };
    try {
      safeLocalStorage().setItem(key, JSON.stringify(next));
    } catch {
      // Storage full: the choice holds for this session only.
    }
  }

  return { folded, toggle };
}
