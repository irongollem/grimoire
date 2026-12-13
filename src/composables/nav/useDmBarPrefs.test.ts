import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CampaignRule } from "@/types/rule.types";

const h = await vi.hoisted(async () => {
  const { reactive, ref } = await import("vue");
  return {
    auth: reactive<{ user: { id: string } | null }>({ user: null }),
    wide: ref(false),
    rules: ref<unknown[]>([]),
  };
});

vi.mock("@/stores/auth", () => ({ useAuthStore: () => h.auth }));
vi.mock("@/composables/useBreakpoint", async () => {
  const { computed } = await import("vue");
  return { useAbove: () => computed(() => h.wide.value) };
});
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
  const { useDmBarPrefs } = await import("./useDmBarPrefs");
  return useDmBarPrefs();
}
const routes = (items: { to: string }[]) => items.map((item) => item.to);
type Prefs = Awaited<ReturnType<typeof load>>;
/** Saves a table order as the editor does: every page, with these first. */
const pin = (prefs: Prefs, ...first: string[]) =>
  prefs.save("play", [...first, ...routes(prefs.barItems("play")).filter((to) => !first.includes(to))]);

describe("useDmBarPrefs", () => {
  beforeEach(() => {
    localStorage.clear();
    h.auth.user = { id: "a" };
    h.wide.value = false;
    h.rules.value = [rule(true)];
  });

  // Bug caught: the next account on a shared device gets the last DM's bar, or the order is lost on reload.
  it("keeps a saved order for the account that made it, across a reload", async () => {
    const prefs = await load();
    pin(prefs, "/vault", "/dashboard");
    expect(routes((await load()).barItems("play")).slice(0, 2)).toEqual(["/vault", "/dashboard"]);
    h.auth.user = { id: "b" };
    expect(routes((await load()).barItems("play")).slice(0, 2)).toEqual(["/dashboard", "/party"]);
  });

  // Bug caught: the bar and the editor hold separate state, so a change needs a reload to show.
  it("shows a save and a reset on every user of the composable at once", async () => {
    vi.resetModules();
    const { useDmBarPrefs } = await import("./useDmBarPrefs");
    const bar = useDmBarPrefs();
    const editor = useDmBarPrefs();
    expect(routes(bar.barItems("play"))[0]).toBe("/dashboard");
    pin(editor, "/vault", "/dashboard");
    expect(routes(bar.barItems("play"))[0]).toBe("/vault");
    editor.reset("play");
    expect(routes(bar.barItems("play"))[0]).toBe("/dashboard");
  });

  // Bug caught: a signed-out visitor's order written under a key the next account could read.
  it("stores nothing when signed out", async () => {
    h.auth.user = null;
    const prefs = await load();
    pin(prefs, "/vault", "/dashboard");
    expect(localStorage.length).toBe(0);
  });

  // Bug caught: a damaged entry in storage throws and takes the whole bar with it.
  it.each(["{not json", "null", "7", '{"play":"/vault"}', '{"play":[3,null]}'])("falls back to the default for %s", async (raw) => {
    localStorage.setItem("grimoire:dm-bar:a", raw);
    expect(routes((await load()).barItems("play")).slice(0, 3)).toEqual(["/dashboard", "/party", "/encounters"]);
  });

  // Bug caught: a pinned rule page stays on the bar with the rule off, or a later save forgets it was pinned.
  it("hides a pinned page while its rule is off and remembers its place through a save", async () => {
    const prefs = await load();
    pin(prefs, "/dashboard", "/crafting", "/party");
    h.rules.value = [rule(false)];
    expect(routes(prefs.barItems("play"))).not.toContain("/crafting");
    prefs.save("play", routes(prefs.barItems("play")));
    h.rules.value = [rule(true)];
    expect(routes(prefs.barItems("play")).slice(0, 3)).toEqual(["/dashboard", "/crafting", "/party"]);
  });

  // Bug caught: a print-sized tool offered for a phone's bar.
  it("offers desktop-only pages from md up only", async () => {
    const prefs = await load();
    expect(routes(prefs.barItems("play"))).not.toContain("/cartographer");
    h.wide.value = true;
    expect(routes(prefs.barItems("play"))).toContain("/cartographer");
  });
});
