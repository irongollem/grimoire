// Which pages sit on the DM's bottom bar, in what order, for prep and for the table (#1437 p1).
import { computed, ref } from "vue";
import { sessionTabs, type DmMode, type NavItem } from "@/lib/nav";
import { safeLocalStorage } from "@/lib/safeLocalStorage";
import { applySavedOrder } from "@/lib/savedOrder";
import { useVisibleNav } from "@/composables/nav/useVisibleNav";
import { useTableAccess } from "@/composables/campaign/useTableAccess";
import { useGameSystem } from "@/composables/rules/useGameSystem";
import { useAbove } from "@/composables/useBreakpoint";
import { useAuthStore } from "@/stores/auth";

// Per account and per device, by design: a phone's bar and a desktop's bar are
// different things (three slots against ten), so one order does not fit both.
const KEY = "grimoire:dm-bar";

/** Saved routes per mode. A mode with no entry shows the default order. */
type DmBarOrders = Partial<Record<DmMode, string[]>>;

function readOrders(key: string): DmBarOrders {
  try {
    const parsed: unknown = JSON.parse(safeLocalStorage().getItem(key) ?? "null");
    if (typeof parsed !== "object" || parsed === null) return {};
    const orders: DmBarOrders = {};
    for (const mode of ["prep", "play"] as const) {
      const routes: unknown = (parsed as Record<string, unknown>)[mode];
      if (Array.isArray(routes)) orders[mode] = routes.filter((v): v is string => typeof v === "string");
    }
    return orders;
  } catch {
    return {};
  }
}

// Shared by the bar and its editor, and still right for the session if storage refuses the write.
const written = ref<Record<string, DmBarOrders>>({});

export function useDmBarPrefs() {
  const auth = useAuthStore();
  const { offers } = useGameSystem();
  const { open: tableOpen } = useTableAccess();
  const { items: visibleNav } = useVisibleNav();

  // How many tabs this width holds, beside the centre action and More.
  const mdUp = useAbove("md");
  const lgUp = useAbove("lg");
  const xlUp = useAbove("xl");
  const barSize = computed(() => (xlUp.value ? 10 : lgUp.value ? 8 : mdUp.value ? 6 : 3));

  const storageKey = computed(() => (auth.user ? `${KEY}:${auth.user.id}` : null));
  const orders = computed<DmBarOrders>(() => {
    const key = storageKey.value;
    return key ? (written.value[key] ?? readOrders(key)) : {};
  });

  /** Every page that can be pinned in a mode, in bar order: the first `barSize` are on the bar. */
  function barItems(mode: DmMode): NavItem[] {
    const visible = new Set(visibleNav.value.map((item) => item.to));
    const defaults = sessionTabs(mode, offers, tableOpen.value).filter((item) => visible.has(item.to));
    const first = new Set(defaults.map((item) => item.to));
    const candidates = [...defaults, ...visibleNav.value.filter((item) => !first.has(item.to))].filter(
      (item) => mdUp.value || !item.desktopOnly,
    );
    return applySavedOrder(candidates, orders.value[mode] ?? [], (item) => item.to);
  }

  function store(next: DmBarOrders): void {
    const key = storageKey.value;
    if (!key) return;
    written.value = { ...written.value, [key]: next };
    try {
      safeLocalStorage().setItem(key, JSON.stringify(next));
    } catch {
      // Storage full: the order holds for this session only.
    }
  }

  function save(mode: DmMode, routes: readonly string[]): void {
    const next = [...routes];
    // A saved page that is out of sight right now (rule off, narrow screen) keeps its place.
    const previous = orders.value[mode] ?? [];
    previous.forEach((route, i) => {
      if (next.includes(route)) return;
      const at = i > 0 ? next.indexOf(previous[i - 1]) : -1;
      next.splice(at + 1, 0, route);
    });
    store({ ...orders.value, [mode]: next });
  }

  function reset(mode: DmMode): void {
    const next = { ...orders.value };
    delete next[mode];
    store(next);
  }

  return { barSize, barItems, save, reset };
}
