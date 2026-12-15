import { describe, expect, it } from "vitest";
import { dungeonCraftTabRedirect } from "./dungeonCraftRedirect";

describe("dungeonCraftTabRedirect", () => {
  // Bug caught: an old tab link stays on Dungeon Craft, which no longer has the tab.
  it.each([
    ["roll-tables", { path: "/roll-tables" }],
    ["loot-tables", { path: "/vault", query: { tab: "loot-tables" } }],
    ["notice-boards", { path: "/locations", query: { tab: "notice-boards" } }],
    ["cartographer", { path: "/cartographer" }],
  ])("sends tab=%s to its new home", (tab, expected) => {
    expect(dungeonCraftTabRedirect({ query: { tab } })).toEqual(expected);
  });

  // Bug caught: a Stripe return (credit_purchase) dropped by the redirect.
  it("keeps the other query keys, and drops tab where the target has none", () => {
    expect(dungeonCraftTabRedirect({ query: { tab: "roll-tables", credit_purchase: "ok" } })).toEqual({
      path: "/roll-tables",
      query: { credit_purchase: "ok" },
    });
    expect(dungeonCraftTabRedirect({ query: { tab: "loot-tables", credit_purchase: "ok" } })).toEqual({
      path: "/vault",
      query: { credit_purchase: "ok", tab: "loot-tables" },
    });
  });

  // Bug caught: the surviving tabs bounced away in a loop.
  it.each([["features"], ["traps"], ["puzzles"], [undefined], ["nonsense"]])("leaves tab=%s alone", (tab) => {
    expect(dungeonCraftTabRedirect({ query: tab ? { tab } : {} })).toBeUndefined();
  });
});
