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
});
