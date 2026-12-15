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

  // Bug caught: beforeEnter not wired, so ?tab=cartographer renders a Features page.
  it("sends an old Dungeon Craft tab link to its new home", async () => {
    const r = createRouter({ history: createMemoryHistory(), routes });
    const guard = r.resolve("/dungeon-craft?tab=cartographer").matched.at(-1)?.beforeEnter;
    expect(guard).toBeTypeOf("function");
    expect((guard as (to: unknown) => unknown)(r.resolve("/dungeon-craft?tab=cartographer"))).toEqual({ path: "/cartographer" });
  });

  it("redirects the loot-table and notice-board lists to their new pages", () => {
    expect(router.resolve("/loot-tables").matched.at(-1)?.redirect).toEqual({ path: "/vault", query: { tab: "loot-tables" } });
    expect(router.resolve("/notice-boards").matched.at(-1)?.redirect).toEqual({ path: "/locations", query: { tab: "notice-boards" } });
  });
});
