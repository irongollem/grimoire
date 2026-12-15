import { computed, type ComputedRef } from "vue";
import { CAMPAIGN_SETTINGS, NAV_GROUPS, navItemHiddenByFlag, type NavGroup, type NavItem } from "@/lib/nav";
import { useTableAccess } from "@/composables/campaign/useTableAccess";
import { useGameSystem } from "@/composables/rules/useGameSystem";
import { isRuleEffectivelyEnabled, useOptionalRules } from "@/composables/rules/useOptionalRules";
import { useSimulacrumConfig } from "@/composables/simulacrum/useSimulacrumConfig";

/**
 * The nav the active campaign shows: its optional rules, its game system, the Simulacrum flag and the AI table.
 * A group with nothing left drops out. Width (`desktopOnly`) is each surface's own call.
 * `items` is every page shown, Campaign settings included; `groups` is the sidebar's list, which leaves it to
 * the gear beside the campaign name.
 */
export function useVisibleNav(): { groups: ComputedRef<NavGroup[]>; items: ComputedRef<NavItem[]> } {
  const { data: campaignRules } = useOptionalRules();
  const { mode: simulacrumMode } = useSimulacrumConfig();
  const { offers } = useGameSystem();
  const { open: tableOpen } = useTableAccess();

  const shown = (item: NavItem) =>
    (!item.ruleKey || isRuleEffectivelyEnabled(campaignRules.value, item.ruleKey)) &&
    !navItemHiddenByFlag(item, simulacrumMode.value === "hidden", offers, tableOpen.value);

  const groups = computed(() =>
    NAV_GROUPS.map((group) => ({ ...group, items: group.items.filter(shown) })).filter((group) => group.items.length > 0),
  );
  const items = computed(() => [...groups.value.flatMap((group) => group.items), ...[CAMPAIGN_SETTINGS].filter(shown)]);

  return { groups, items };
}
