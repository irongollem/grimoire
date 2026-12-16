// Module-level state is intentional — singleton shared between PlayerLayout and PlayerSettingsView.
import { safeLocalStorage } from "@/lib/safeLocalStorage";
import { applySavedOrder } from "@/lib/savedOrder";
import { ref, computed, watch } from "vue";
import { ALL_PLAYER_NAV, defaultPlayerNav, isCaster, playerNavItemOffered } from "@/lib/playerNav";
import { useParty } from "@/composables/party/useParty";
import { useOptionalRules, isRuleEffectivelyEnabled } from "@/composables/rules/useOptionalRules";
import { useGameSystem } from "@/composables/rules/useGameSystem";
import { useAuthStore } from "@/stores/auth";
import { useTableUiStore } from "@/aiTable/public/table";

const NAV_ORDER_KEY = "grimoire_nav_order_v2";
// Pre-#977 key: stored `to` paths, where "/play" meant the character sheet.
const LEGACY_NAV_ORDER_KEY = "grimoire_nav_order";
const LEGACY_PATH_TO_ID: Readonly<Record<string, string>> = {
  "/play": "character",
  ...Object.fromEntries(
    ALL_PLAYER_NAV.filter((item) => item.to !== "/play" && item.to !== "/play/character").map((item) => [item.to, item.id]),
  ),
};

function readStringArray(key: string): string[] | null {
  try {
    const raw = safeLocalStorage().getItem(key);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : null;
  } catch {
    return null;
  }
}

/** Reads the saved order (ids), converting the legacy path-keyed one once. */
export function loadNavOrder(): string[] {
  const current = readStringArray(NAV_ORDER_KEY);
  if (current) return current;
  const legacy = readStringArray(LEGACY_NAV_ORDER_KEY);
  if (!legacy) return [];
  const ids = legacy.flatMap((path) => {
    const id = LEGACY_PATH_TO_ID[path];
    return id ? [id] : [];
  });
  if (!ids.includes("hearth")) ids.unshift("hearth");
  try {
    safeLocalStorage().setItem(NAV_ORDER_KEY, JSON.stringify(ids));
    safeLocalStorage().removeItem(LEGACY_NAV_ORDER_KEY);
  } catch {
    // Storage unavailable: the converted order still applies for this session.
  }
  return ids;
}

const navOrder = ref<string[]>(loadNavOrder());

// Whether each character casts, as last seen: the party arrives after the bar is drawn, and tabs that swap places under a
// thumb on every reload are worse than a guess one visit old.
const casterKey = (memberId: string) => `grimoire_nav_caster:${memberId}`;

/** The character this account plays (or the DM previews), from the party list the player layout already reads. */
export function useSeatMember() {
  const auth = useAuthStore();
  const tableUi = useTableUiStore();
  const memberId = computed(() => tableUi.playingAsMemberId ?? auth.linkedPartyMemberId);
  const { data: party } = useParty(() => !!memberId.value);
  const member = computed(() => party.value?.find((m) => m.id === memberId.value) ?? null);
  return { memberId, member };
}

export function usePlayerNavPrefs() {
  // A tab for a module the DM has switched off must not appear in the portal.
  // The rule query is campaign-scoped and cached, so calling it here is cheap.
  // While it loads, `isRuleEffectivelyEnabled` falls back to the rule's
  // `defaultEnabled`, so an on-by-default tab never flickers out and back in.
  const { data: campaignRules } = useOptionalRules();
  const { offers } = useGameSystem();
  const auth = useAuthStore();
  const tableUi = useTableUiStore();
  const { memberId, member } = useSeatMember();

  watch(
    member,
    (m) => {
      if (!m) return;
      try {
        safeLocalStorage().setItem(casterKey(m.id), isCaster(m.spell_slots) ? "1" : "0");
      } catch {
        // Storage unavailable: the next load starts from the non-caster order.
      }
    },
    { immediate: true },
  );

  const caster = computed(() => {
    if (member.value) return isCaster(member.value.spell_slots);
    return !!memberId.value && safeLocalStorage().getItem(casterKey(memberId.value)) === "1";
  });
  const sortedNav = computed(() => applySavedOrder(defaultPlayerNav(caster.value), navOrder.value, (item) => item.id));

  const visibleNav = computed(() => {
    // No campaign membership (#729): every campaign-scoped tab would only
    // bounce off the router guard back to the pool, so show the pool alone.
    // playing a character keeps the full nav — the preview *is* a membership's view.
    if (!auth.isPlayer && !tableUi.playingAs) {
      return sortedNav.value.filter((item) => item.standalone);
    }
    return sortedNav.value.filter(
      (item) =>
        playerNavItemOffered(item, offers) &&
        (!item.ruleKey || isRuleEffectivelyEnabled(campaignRules.value, item.ruleKey)),
    );
  });

  function setNavOrder(order: string[]) {
    navOrder.value = order;
    try {
      safeLocalStorage().setItem(NAV_ORDER_KEY, JSON.stringify(order));
    } catch {
      // Storage unavailable: the order holds for this session only.
    }
  }

  return {
    navOrder,
    /** Rule-gated — a module the DM switched off is absent everywhere, including
     *  the reorder UI. A tab dropped from the saved order simply falls back to
     *  its default position if the rule is turned back on. */
    sortedNav: visibleNav,
    setNavOrder,
  };
}
