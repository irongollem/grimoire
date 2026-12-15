import { computed, type ComputedRef } from "vue";
import { CAMPAIGN_SETTINGS, NAV_GROUPS, navItemHiddenByFlag, withoutHostedTabs, type NavGroup, type NavItem } from "@/lib/nav";
import { useTableAccess } from "@/composables/campaign/useTableAccess";
import { useGameSystem } from "@/composables/rules/useGameSystem";
import { isRuleEffectivelyEnabled, useOptionalRules } from "@/composables/rules/useOptionalRules";
import { useSimulacrumConfig } from "@/composables/simulacrum/useSimulacrumConfig";

/**
 * The nav the active campaign shows: its optional rules, its game system, the Simulacrum flag and the AI table.
 * A group with nothing left drops out. Width (`desktopOnly`) is each surface's own call.
 * `pages` is every page shown, Campaign settings and tab rows included (Look up reads it). `groups` is the
 * sidebar's list and `items` the same flat, for the rail, More sheet and bar pins: both leave Campaign settings to
 * the gear beside the campaign name (`items` keeps it for the pins) and leave out a tab whose host page is shown
 * (`withoutHostedTabs`).
 */
export function useVisibleNav(): {
  groups: ComputedRef<NavGroup[]>;
  items: ComputedRef<NavItem[]>;
  pages: ComputedRef<NavItem[]>;
} {
  const { data: campaignRules } = useOptionalRules();
  const { mode: simulacrumMode } = useSimulacrumConfig();
  const { offers } = useGameSystem();
  const { open: tableOpen } = useTableAccess();

  const shown = (item: NavItem) =>
    (!item.ruleKey || isRuleEffectivelyEnabled(campaignRules.value, item.ruleKey)) &&
    !navItemHiddenByFlag(item, simulacrumMode.value === "hidden", offers, tableOpen.value);

  const shownGroups = computed(() =>
    NAV_GROUPS.map((group) => ({ ...group, items: group.items.filter(shown) })).filter((group) => group.items.length > 0),
  );
  const pages = computed(() => [...shownGroups.value.flatMap((group) => group.items), ...[CAMPAIGN_SETTINGS].filter(shown)]);
  const hosted = computed(() => new Set(withoutHostedTabs(pages.value)));
  const groups = computed(() =>
    shownGroups.value
      .map((group) => ({ ...group, items: group.items.filter((item) => hosted.value.has(item)) }))
      .filter((group) => group.items.length > 0),
  );
  const items = computed(() => pages.value.filter((item) => hosted.value.has(item)));

  return { groups, items, pages };
}
