import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CampaignRule } from "@/types/rule.types";

const h = await vi.hoisted(async () => {
  const { reactive, ref } = await import("vue");
  return {
    auth: reactive<{ user: { id: string } | null }>({ user: null }),
    route: reactive({ path: "/dashboard" }),
    rules: ref<unknown[]>([]),
  };
});

vi.mock("vue-router", () => ({ useRoute: () => h.route }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => h.auth }));
vi.mock("@/composables/rules/useOptionalRules", async (original) => ({
  ...(await original<typeof import("@/composables/rules/useOptionalRules")>()),
  useOptionalRules: () => ({ data: h.rules }),
}));
vi.mock("@/composables/rules/useGameSystem", () => ({ useGameSystem: () => ({ offers: () => true }) }));
vi.mock("@/composables/simulacrum/useSimulacrumConfig", () => ({ useSimulacrumConfig: () => ({ mode: { value: "hidden" } }) }));
vi.mock("@/composables/campaign/useTableAccess", () => ({ useTableAccess: () => ({ open: { value: false } }) }));

const rule = (enabled: boolean) => ({ rule_key: "crafting", enabled }) as CampaignRule;

/** A fresh module, as after a reload: only what storage holds survives. */
async function load() {
  vi.resetModules();
  const { useDmNavPrefs } = await import("./useDmNavPrefs");
  return useDmNavPrefs();
}
type Prefs = Awaited<ReturnType<typeof load>>;
type Groups = Prefs["groups"]["value"];
const routes = (groups: Groups, id: string) => groups.find((g) => g.id === id)?.items.map((item) => item.to) ?? [];
/** Drags a page to the front of its group, as the editor does: every row it shows, that one first. */
const lead = (prefs: Prefs, id: "run" | "world", to: string) =>
  prefs.setOrder(id, [to, ...routes(prefs.editGroups.value, id).filter((r) => r !== to)]);

describe("useDmNavPrefs", () => {
  beforeEach(() => {
    localStorage.clear();
    h.auth.user = { id: "a" };
    h.route.path = "/dashboard";
    h.rules.value = [rule(true)];
  });

  // Bug caught: the next account on a shared device gets the last DM's sidebar, or it is lost on reload.
  it("keeps order, hidden pages and folds for the account that made them, across a reload", async () => {
    const prefs = await load();
    lead(prefs, "world", "/quests");
    prefs.toggleHidden("/npcs");
    prefs.toggleFold("run");

    const again = await load();
    expect(routes(again.groups.value, "world")[0]).toBe("/quests");
    expect(routes(again.groups.value, "world")).not.toContain("/npcs");
    expect(again.isFolded("run")).toBe(true);

    h.auth.user = { id: "b" };
    const other = await load();
    expect(routes(other.groups.value, "world")[0]).toBe("/npcs");
    expect(other.isFolded("run")).toBe(false);
  });

  // Bug caught: all four groups open on first run (they do not fit a laptop), or Run and World shut.
  it("folds Library and Make, and only those, on first run", async () => {
    const prefs = await load();
    expect((["run", "world", "library", "make"] as const).map((id) => prefs.isFolded(id))).toEqual([false, false, true, true]);
  });

  // Bug caught: the registry default beating the DM's choice, so an opened group shuts again on reload.
  it("remembers a group opened against its default", async () => {
    (await load()).toggleFold("library");
    expect((await load()).isFolded("library")).toBe(false);
  });

  // Bug caught: reordering one group overwrites the order saved for another.
  it("reorders one group and leaves the others as they were", async () => {
    const prefs = await load();
    lead(prefs, "world", "/quests");
    const world = routes(prefs.groups.value, "world");
    lead(prefs, "run", "/notes");
    expect(routes(prefs.groups.value, "run")[0]).toBe("/notes");
    expect(routes(prefs.groups.value, "world")).toEqual(world);
  });

  // Bug caught: a page added to the registry after an order was saved lands at the top or end of its group
  // (or is dropped) instead of right after the page that precedes it by default.
  it("places a page the saved order has never seen after its default predecessor", async () => {
    localStorage.setItem(
      "grimoire:dm-nav:a",
      JSON.stringify({ order: ["/codex", "/vault", "/monsters"], hidden: [], folds: {} }),
    );
    const library = routes((await load()).groups.value, "library");
    expect(library.indexOf("/roll-tables")).toBe(library.indexOf("/vault") + 1);
  });

  // Bug caught: hiding a page shuffles the saved order, its own group's or another's.
  it("moves nothing when a page is hidden, and keeps it in place in the editor", async () => {
    const prefs = await load();
    lead(prefs, "world", "/quests");
    lead(prefs, "run", "/notes");
    const world = routes(prefs.groups.value, "world");
    const run = routes(prefs.groups.value, "run");

    prefs.toggleHidden("/party");
    expect(routes(prefs.groups.value, "world")).toEqual(world);
    expect(routes(prefs.groups.value, "run")).toEqual(run.filter((to) => to !== "/party"));
    expect(routes(prefs.editGroups.value, "run")).toEqual(run);
    const rows = prefs.editGroups.value.flatMap((g) => g.items);
    expect(rows.filter((item) => item.hidden).map((item) => item.to)).toEqual(["/party"]);

    prefs.toggleHidden("/party");
    expect(routes(prefs.groups.value, "run")).toEqual(run);
  });

  // Bug caught: hiding the page you are on removes the sidebar's only mark of where you are.
  it.each(["/party", "/party/abc"])("keeps a hidden page listed while %s is open", async (path) => {
    const prefs = await load();
    prefs.toggleHidden("/party");
    h.route.path = path;
    expect(routes(prefs.groups.value, "run")).toContain("/party");
    h.route.path = "/partying";
    expect(routes(prefs.groups.value, "run")).not.toContain("/party");
  });

  // Bug caught: a group whose every page is hidden left behind as a bare heading, or gone from the editor too.
  it("drops an emptied group from the sidebar and keeps it in the editor", async () => {
    const prefs = await load();
    for (const to of routes(prefs.editGroups.value, "make")) prefs.toggleHidden(to);
    expect(prefs.groups.value.map((g) => g.id)).not.toContain("make");
    expect(prefs.editGroups.value.map((g) => g.id)).toContain("make");
  });

  // Bug caught: reordering while a rule is off forgets where its page was.
  it("keeps the saved place of a page whose rule is off through a reorder", async () => {
    const prefs = await load();
    prefs.setOrder("run", ["/dashboard", "/crafting", "/party"]);
    h.rules.value = [rule(false)];
    expect(routes(prefs.editGroups.value, "run")).not.toContain("/crafting");
    lead(prefs, "run", "/notes");
    h.rules.value = [rule(true)];
    expect(routes(prefs.groups.value, "run").slice(0, 4)).toEqual(["/notes", "/dashboard", "/crafting", "/party"]);
  });

  // Bug caught: reset leaving pages hidden or reordered, or leaving the groups as the DM opened and shut them.
  it("resets order, hidden pages and folds to the first-run look", async () => {
    const prefs = await load();
    const run = routes(prefs.groups.value, "run");
    lead(prefs, "run", "/notes");
    prefs.toggleHidden("/party");
    prefs.toggleFold("library");
    prefs.toggleFold("run");
    prefs.reset();
    expect(routes(prefs.groups.value, "run")).toEqual(run);
    expect((["run", "library", "make"] as const).map((id) => prefs.isFolded(id))).toEqual([false, true, true]);
  });

  // Bug caught: editing shows groups open by saving an unfold, so the DM's folds are gone once editing ends.
  it("shows every group open while editing and leaves the saved folds alone", async () => {
    const prefs = await load();
    prefs.toggleFold("run");
    const saved = localStorage.getItem("grimoire:dm-nav:a");
    prefs.editing.value = true;
    expect((["run", "library", "make"] as const).map((id) => prefs.isFolded(id))).toEqual([false, false, false]);
    expect(localStorage.getItem("grimoire:dm-nav:a")).toBe(saved);
    prefs.editing.value = false;
    expect((["run", "library", "make"] as const).map((id) => prefs.isFolded(id))).toEqual([true, true, true]);
  });

  // Bug caught: two open tabs overwrite each other, the later write throwing away the earlier tab's choices.
  it("takes another tab's saved choices instead of overwriting them", async () => {
    const prefs = await load();
    prefs.toggleHidden("/party");
    const key = "grimoire:dm-nav:a";
    localStorage.setItem(key, JSON.stringify({ order: [], hidden: ["/npcs"], folds: { library: false } }));
    window.dispatchEvent(new StorageEvent("storage", { key, newValue: localStorage.getItem(key) }));
    expect(routes(prefs.groups.value, "run")).toContain("/party");
    expect(routes(prefs.groups.value, "world")).not.toContain("/npcs");
    expect(prefs.isFolded("library")).toBe(false);
    prefs.toggleFold("run");
    expect(JSON.parse(localStorage.getItem(key) ?? "{}").hidden).toEqual(["/npcs"]);
  });

  // Bug caught: the sidebar and the rail hold separate state, so a change needs a reload to show.
  it("shows a change and the edit mode on every user of the composable at once", async () => {
    vi.resetModules();
    const { useDmNavPrefs } = await import("./useDmNavPrefs");
    const sidebar = useDmNavPrefs();
    const rail = useDmNavPrefs();
    expect(routes(rail.groups.value, "run")).toContain("/party");
    sidebar.toggleHidden("/party");
    sidebar.editing.value = true;
    expect(routes(rail.groups.value, "run")).not.toContain("/party");
    expect(rail.editing.value).toBe(true);
  });

  // Bug caught: a signed-out visitor's choices written under a key the next account could read.
  it("stores nothing when signed out", async () => {
    h.auth.user = null;
    const prefs = await load();
    prefs.toggleHidden("/party");
    prefs.toggleFold("library");
    expect(localStorage.length).toBe(0);
  });

  // Bug caught: a damaged entry in storage throws, or a wrong type is read as a choice, and takes the sidebar with it.
  it.each(["{not json", "null", "7", '{"order":"/notes","hidden":7,"folds":null}', '{"order":[3],"hidden":[null],"folds":{"library":"no"}}'])(
    "falls back to the default for %s",
    async (raw) => {
      localStorage.setItem("grimoire:dm-nav:a", raw);
      const prefs = await load();
      expect(routes(prefs.groups.value, "run").slice(0, 2)).toEqual(["/dashboard", "/party"]);
      expect(prefs.isFolded("library")).toBe(true);
    },
  );
});
