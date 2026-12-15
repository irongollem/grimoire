// Which pages the DM's sidebar and rail show, in what order, and which groups are folded (#1437 n1).
import { computed, ref, type ComputedRef } from "vue";
import { dmNavEditing as editing } from "@/composables/nav/dmNavEditing";
import { useRoute } from "vue-router";
import { NAV_GROUPS, type NavGroup, type NavGroupId, type NavItem } from "@/lib/nav";
import { safeLocalStorage } from "@/lib/safeLocalStorage";
import { applySavedOrder, keepUnseenKeys } from "@/lib/savedOrder";
import { useVisibleNav } from "@/composables/nav/useVisibleNav";
import { useAuthStore } from "@/stores/auth";

const KEY = "grimoire:dm-nav";

interface DmNavPrefs {
  /** Saved routes of every group in one list: only their order within a group matters. */
  order: string[];
  hidden: string[];
  /** A group with no entry folds as the registry says. */
  folds: Partial<Record<NavGroupId, boolean>>;
}

// `Omit`, not a bare intersection: array methods on `NavItem[] & Row[]` would not see `hidden`.
export type DmNavEditGroup = Omit<NavGroup, "items"> & { items: (NavItem & { hidden: boolean })[] };

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};

function readPrefs(key: string): DmNavPrefs {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(safeLocalStorage().getItem(key) ?? "null");
  } catch {
    // A damaged entry reads as nothing saved.
  }
  const saved = record(parsed);
  const folds: DmNavPrefs["folds"] = {};
  for (const { id } of NAV_GROUPS) {
    const folded = record(saved.folds)[id];
    if (typeof folded === "boolean") folds[id] = folded;
  }
  return { order: strings(saved.order), hidden: strings(saved.hidden), folds };
}

// Shared by the sidebar and the rail, and still right for the session if storage refuses the write.
const written = ref<Record<string, DmNavPrefs>>({});

// Another tab wrote this account's prefs: take its copy instead of overwriting it with ours on the next write.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === null) written.value = {};
    else if (event.key.startsWith(`${KEY}:`)) written.value = { ...written.value, [event.key]: readPrefs(event.key) };
  });
}

export function useDmNavPrefs() {
  const auth = useAuthStore();
  const route = useRoute();
  const { groups: visibleGroups } = useVisibleNav();

  const storageKey = computed(() => (auth.user ? `${KEY}:${auth.user.id}` : null));
  const prefs = computed<DmNavPrefs>(() => {
    const key = storageKey.value;
    return key ? (written.value[key] ?? readPrefs(key)) : { order: [], hidden: [], folds: {} };
  });

  /** The sidebar as the editor shows it: saved order, hidden pages still in their places. */
  const editGroups: ComputedRef<DmNavEditGroup[]> = computed(() => {
    const hidden = new Set(prefs.value.hidden);
    return visibleGroups.value.map((group) => ({
      ...group,
      items: applySavedOrder(group.items, prefs.value.order, (item) => item.to).map((item) => ({
        ...item,
        hidden: hidden.has(item.to),
      })),
    }));
  });

  const isActive = (to: string) => route.path === to || route.path.startsWith(`${to}/`);

  /** The sidebar as browsed. The page being looked at stays listed even when hidden. */
  const groups: ComputedRef<NavGroup[]> = computed(() =>
    editGroups.value
      .map((group) => ({ ...group, items: group.items.filter((item) => !item.hidden || isActive(item.to)) }))
      .filter((group) => group.items.length > 0),
  );

  function store(change: Partial<DmNavPrefs>): void {
    const key = storageKey.value;
    if (!key) return;
    const next = { ...prefs.value, ...change };
    written.value = { ...written.value, [key]: next };
    try {
      safeLocalStorage().setItem(key, JSON.stringify(next));
    } catch {
      // Storage full: the choice holds for this session only.
    }
  }

  const savedFold = (id: NavGroupId): boolean =>
    prefs.value.folds[id] ?? NAV_GROUPS.find((group) => group.id === id)?.startsFolded ?? false;

  /** While the sidebar is edited every group shows open, whatever is saved; the saved fold is untouched. */
  const isFolded = (id: NavGroupId): boolean => !editing.value && savedFold(id);

  function toggleFold(id: NavGroupId): void {
    store({ folds: { ...prefs.value.folds, [id]: !savedFold(id) } });
  }

  function setOrder(id: NavGroupId, routes: string[]): void {
    const members = new Set(NAV_GROUPS.find((group) => group.id === id)?.items.map((item) => item.to));
    const others = prefs.value.order.filter((to) => !members.has(to));
    const previous = prefs.value.order.filter((to) => members.has(to));
    store({ order: [...others, ...keepUnseenKeys(routes, previous)] });
  }

  function toggleHidden(to: string): void {
    const { hidden } = prefs.value;
    store({ hidden: hidden.includes(to) ? hidden.filter((r) => r !== to) : [...hidden, to] });
  }

  /** Everything back to the first-run look: order, hidden pages and folds. */
  function reset(): void {
    store({ order: [], hidden: [], folds: {} });
  }

  return { groups, editGroups, isFolded, toggleFold, setOrder, toggleHidden, reset, editing };
}
