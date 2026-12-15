import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { useVisibleNav } from "./useVisibleNav";
import type { GameFeature } from "@/systems/registry";
import type { CampaignRule } from "@/types/rule.types";

const rules = ref<CampaignRule[]>([]);
const offered = ref<(feature: GameFeature) => boolean>(() => true);

vi.mock("@/composables/rules/useOptionalRules", async (original) => ({
  ...(await original<typeof import("@/composables/rules/useOptionalRules")>()),
  useOptionalRules: () => ({ data: rules }),
}));
vi.mock("@/composables/rules/useGameSystem", () => ({ useGameSystem: () => ({ offers: (f: GameFeature) => offered.value(f) }) }));
vi.mock("@/composables/simulacrum/useSimulacrumConfig", () => ({ useSimulacrumConfig: () => ({ mode: ref("hidden") }) }));
vi.mock("@/composables/campaign/useTableAccess", () => ({ useTableAccess: () => ({ open: ref(false) }) }));

const rule = (rule_key: string, enabled: boolean) => ({ rule_key, enabled }) as CampaignRule;
const routesOf = (items: { to: string }[]) => items.map((item) => item.to);

describe("useVisibleNav", () => {
  beforeEach(() => {
    rules.value = [];
    offered.value = () => true;
  });

  // Bug caught: Campaign settings listed as a sidebar row again, or gone from Look up and the bar's pins (#1437).
  it("keeps Campaign settings among the pages but in no group", () => {
    const { groups, items } = useVisibleNav();
    expect(routesOf(items.value)).toContain("/campaign/settings");
    expect(routesOf(groups.value.flatMap((group) => group.items))).not.toContain("/campaign/settings");
  });

  // Bug caught: a page of a rule the campaign switched off still listed (and found by Look up).
  it("hides a page while its optional rule is off", () => {
    const { items } = useVisibleNav();
    rules.value = [rule("crafting", true)];
    expect(routesOf(items.value)).toContain("/crafting");
    rules.value = [rule("crafting", false)];
    expect(routesOf(items.value)).not.toContain("/crafting");
  });

  // Bug caught: a 5e page listed in a campaign whose system lacks it.
  it("hides what the game system does not offer", () => {
    const { items } = useVisibleNav();
    offered.value = (feature) => feature !== "bestiary";
    expect(routesOf(items.value)).not.toContain("/monsters");
    expect(routesOf(items.value)).toContain("/spells");
  });

  // Bug caught: a tab row (Loot tables) listed beside its host in the sidebar, rail and More sheet, or gone from Look up.
  it("keeps a hosted tab out of the lists but in the pages", () => {
    const { groups, items, pages } = useVisibleNav();
    const inGroups = () => routesOf(groups.value.flatMap((group) => group.items));
    expect(inGroups()).toContain("/vault");
    expect(inGroups()).not.toContain("/loot-tables");
    expect(routesOf(items.value)).not.toContain("/loot-tables");
    expect(routesOf(pages.value)).toContain("/loot-tables");
  });

  // Bug caught: Generic (no Item Vault) with no way to Loot tables at all.
  it("promotes a tab to a row when its host is not offered", () => {
    offered.value = (feature) => feature !== "item-vault";
    const { groups, items, pages } = useVisibleNav();
    expect(routesOf(groups.value.flatMap((group) => group.items))).toContain("/loot-tables");
    expect(routesOf(groups.value.flatMap((group) => group.items))).not.toContain("/vault");
    expect(routesOf(items.value)).toContain("/loot-tables");
    expect(routesOf(pages.value)).toContain("/loot-tables");
  });

  // Bug caught: Notice boards becoming a sidebar row beside the Atlas that shows it as a tab.
  it("never lists Notice boards as a row while the Atlas is offered", () => {
    const { groups, pages } = useVisibleNav();
    expect(routesOf(groups.value.flatMap((group) => group.items))).not.toContain("/notice-boards");
    expect(routesOf(pages.value)).toContain("/notice-boards");
  });
});
