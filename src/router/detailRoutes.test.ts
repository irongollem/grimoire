import { createMemoryHistory, createRouter } from "vue-router";
import { describe, expect, it } from "vitest";
import { routes } from "./routes";

/**
 * The list routes that nest their detail so it can present as a modal over the
 * grid (#743). Nesting puts a dynamic segment in the same position as the
 * static siblings each list already had — Vue Router scores static above
 * dynamic so the siblings still win, but that is a property of the router
 * rather than of this file. If it ever stopped holding, `/npcs/sets` would
 * quietly render the sheet for an NPC whose id is the string "web".
 *
 * Quests left this list with epic #850: a quest is a full page with three
 * permanent tabs, never a modal over the log, so `/quests/:id` is asserted
 * separately below rather than here.
 */
const NESTED_LISTS = [
  {
    label: "NPCs",
    list: { path: "/npcs", name: "npcs" },
    detail: { name: "npc-detail", sample: "/npcs/2f1c9a3e-0000-4000-8000-000000000000" },
    // Objects rather than tuples: `it.each` resolves a tuple row against its
    // spread overload, which a readonly tuple does not satisfy.
    siblings: [
      { path: "/npcs/new", name: "npc-new" },
      { path: "/npcs/sets", name: "npc-sets" },
    ],
  },
  {
    label: "monsters",
    list: { path: "/monsters", name: "monsters" },
    detail: { name: "monster-detail", sample: "/monsters/7c4f1b2d-0000-4000-8000-000000000000" },
    siblings: [{ path: "/monsters/new", name: "monster-new" }],
  },
];

const router = createRouter({ history: createMemoryHistory(), routes });

// Read through `resolve`, not a navigation: pushing loaded the World Web's whole page to check where a redirect points,
// which took more than the five seconds a test is given whenever the full suite ran beside it (26 Nov 2026).
it("redirects the old web address to the World Web", () => {
  const r = createRouter({ history: createMemoryHistory(), routes });
  expect(r.resolve("/npcs/web").matched.at(-1)?.redirect).toBe("/web");
  expect(r.resolve("/web").name).toBe("world-web");
});

describe.each(NESTED_LISTS)("$label detail route", ({ list, detail, siblings }) => {
  it.each(siblings)("resolves $path to $name rather than the detail route", ({ path, name }) => {
    expect(router.resolve(path).name).toBe(name);
  });

  it("resolves an id to the detail route", () => {
    const resolved = router.resolve(detail.sample);

    expect(resolved.name).toBe(detail.name);
    expect(resolved.params.id).toBe(detail.sample.split("/").pop());
  });

  it("matches the detail under the list, so the grid can stay mounted behind it", () => {
    expect(router.resolve(detail.sample).matched.map((r) => r.name)).toEqual([
      list.name,
      detail.name,
    ]);
  });

  it("keeps the phone takeover flag reachable through the nesting", () => {
    expect(router.resolve(detail.sample).meta.fullscreenMobile).toBe(true);
    expect(router.resolve(list.path).meta.fullscreenMobile).toBeUndefined();
  });
});

// Dungeon Craft shrank to three tabs (#1437): Roll Tables is its own page, and the other old tabs redirect out.
describe("Roll Tables and the old Dungeon Craft tabs", () => {
  // Bug caught: the old /roll-tables/:id redirect record left in place, bouncing a table to Dungeon Craft.
  it("resolves a roll table by id to its detail route", () => {
    const resolved = router.resolve("/roll-tables/abc");
    expect(resolved.name).toBe("roll-table-detail");
    expect(resolved.params.id).toBe("abc");
    expect(router.resolve("/roll-tables/new").name).toBe("roll-table-new");
    expect(router.resolve("/roll-tables").name).toBe("roll-tables");
  });

  // Bug caught: beforeEnter not wired (or one tab missing from its table), so an old link renders Features.
  it.each([
    ["roll-tables", "/roll-tables"],
    ["loot-tables", "/loot-tables"],
    ["notice-boards", "/locations"],
    ["cartographer", "/cartographer"],
  ])("sends /dungeon-craft?tab=%s to %s and keeps other query keys", (tab, path) => {
    const r = createRouter({ history: createMemoryHistory(), routes });
    const to = r.resolve(`/dungeon-craft?tab=${tab}&credit_purchase=ok`);
    const guard = to.matched.at(-1)?.beforeEnter as (to: unknown) => { path: string; query: Record<string, string> } | undefined;
    expect(guard).toBeTypeOf("function");
    const out = guard(to)!;
    expect(out.path).toBe(path);
    expect(out.query.credit_purchase).toBe("ok");
  });

  it.each(["features", "traps", "puzzles"])("leaves /dungeon-craft?tab=%s where it is", (tab) => {
    const r = createRouter({ history: createMemoryHistory(), routes });
    const to = r.resolve(`/dungeon-craft?tab=${tab}`);
    const guard = to.matched.at(-1)?.beforeEnter as (to: unknown) => unknown;
    expect(guard(to)).toBeUndefined();
  });

  // Bug caught: /loot-tables still a redirect record, or swallowed by /loot-tables/:id.
  it("resolves the loot table list to its own page, not the detail route", () => {
    expect(router.resolve("/loot-tables").name).toBe("loot-tables");
    expect(router.resolve("/loot-tables/abc").name).toBe("loot-table-detail");
  });

  // Bug caught: the notice-board redirect dropping the query it arrived with.
  it("keeps query keys through the notice-board list redirect", () => {
    const redirect = router.resolve("/notice-boards?x=1").matched.at(-1)?.redirect as (to: unknown) => unknown;
    expect(redirect(router.resolve("/notice-boards?x=1"))).toEqual({
      path: "/locations",
      query: { x: "1", tab: "notice-boards" },
    });
  });
});
