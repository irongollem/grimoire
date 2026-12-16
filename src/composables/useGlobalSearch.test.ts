import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, h, nextTick, ref, type App } from "vue";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  result: { data: [] as unknown[], error: null as unknown },
  /** Per-table override; falls back to `result`. */
  byTable: {} as Record<string, { data: unknown[] | null; error: unknown }>,
  report: vi.fn(),
  invoke: vi.fn(),
  rpc: vi.fn(),
  fetchArt: vi.fn(),
  isDM: true,
  isPro: true,
  canSmartSearch: true,
  subscriptionLoading: false,
  isChild: false,
  slugs: ["srd-2024"] as string[] | null,
  ruleset: "2024",
  calls: [] as { table: string; method: string; args: unknown[] }[],
  campaignId: "campaign-1" as string | null,
  /** The gate the search hands `useLibrarySourceSlugs`: whether it may read the books yet. */
  sourcesActive: null as (() => boolean) | null,
  /** Read tables from the in-memory fake (honours filters) instead of the canned-result chain. */
  useFake: false,
}));

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});

vi.mock("@/composables/library/useLibraryArtOverrides", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/composables/library/useLibraryArtOverrides")>()),
  fetchArtOverrideEntries: mocks.fetchArt,
}));
vi.mock("@/lib/observability/sentry", () => ({ reportHandledError: mocks.report }));

/** Any PostgREST chain (`.select().eq().ilike().limit()`...) resolving to `mocks.result`. */
function chain(table: string): unknown {
  const builder: Record<string, unknown> = {};
  return new Proxy(builder, {
    get(_target, prop) {
      if (prop === "then") return (resolve: (v: unknown) => unknown) => resolve(mocks.byTable[table] ?? mocks.result);
      return (...args: unknown[]) => { mocks.calls.push({ table, method: String(prop), args }); return chain(table); };
    },
  });
}

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => { mocks.from(table); return mocks.useFake ? fake.client.from(table) : chain(table); },
    rpc: mocks.rpc,
    functions: { invoke: mocks.invoke },
  },
  getCurrentUser: () => ({ id: "user-1" }),
}));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({
    get activeCampaignId() { return mocks.campaignId; },
    get canSmartSearch() { return mocks.canSmartSearch; },
    get activeCampaign() { return mocks.campaignId === null ? null : { id: mocks.campaignId, user_id: "user-1" }; },
  }) }));
vi.mock("@/composables/library/useEnabledSources", () => ({
  useLibrarySourceSlugs: (active: () => boolean) => {
    mocks.sourcesActive = active;
    return { slugs: { get value() { return mocks.slugs; } }, isLoading: { value: false } };
  },
}));
vi.mock("@/composables/rules/useRuleset", () => ({
  useRuleset: () => ({ ruleset: { get value() { return mocks.ruleset; } } }),
  useTableRuleset: () => ({ ruleset: { get value() { return mocks.ruleset; } } }),
}));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ get isDM() { return mocks.isDM; } }) }));
vi.mock("@/composables/billing/useSubscription", async () => {
  const { computed } = await import("vue");
  return {
    useSubscription: () => ({
      isPro: computed(() => mocks.isPro),
      isLoading: computed(() => mocks.subscriptionLoading),
    }),
  };
});
vi.mock("@/composables/account/useChildAccount", async () => {
  const { computed } = await import("vue");
  return { useChildAccount: () => ({ isChild: computed(() => mocks.isChild), isLoading: computed(() => false) }) };
});

import { PRO_UPSELL_DISMISSED_KEY, SEARCH_DEBOUNCE_MS, SEMANTIC_DEBOUNCE_MS, useGlobalSearch } from "./useGlobalSearch";

let client: QueryClient;
let apps: App[] = [];

function mount<T>(setup: () => T): T {
  let out!: T;
  const app = createApp(defineComponent({ setup() { out = setup(); return () => h("div"); } }));
  app.use(VueQueryPlugin, { queryClient: client });
  app.mount(document.createElement("div"));
  apps.push(app);
  return out;
}

/** Fifteen tables per search: notes, npcs, party_members, monsters, library_monsters,
 *  spells, library_spells, items, locations, quests, factions, deities, canon_entries,
 *  roll_tables, library_roll_tables. */
const TABLES_PER_SEARCH = 15;

describe("useGlobalSearch", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    mocks.from.mockReset();
    mocks.result = { data: [], error: null };
    mocks.byTable = {};
    mocks.report.mockReset();
    mocks.invoke.mockReset();
    mocks.rpc.mockReset();
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    mocks.fetchArt.mockReset();
    mocks.fetchArt.mockResolvedValue({});
    mocks.invoke.mockResolvedValue({ data: { hits: [] }, error: null });
    mocks.isDM = true;
    mocks.isPro = true;
    mocks.canSmartSearch = true;
    mocks.subscriptionLoading = false;
    mocks.isChild = false;
    localStorage.clear();
    mocks.campaignId = "campaign-1";
    mocks.slugs = ["srd-2024"];
    mocks.ruleset = "2024";
    mocks.calls = [];
    mocks.useFake = false;
    fake.reset();
  });
  afterEach(() => {
    apps.forEach((a) => a.unmount());
    apps = [];
    vi.useRealTimers();
  });

  it("searches once when typing pauses, not once per keystroke", async () => {
    const query = ref("");
    const search = mount(() => useGlobalSearch(query));

    for (const typed of ["go", "gob", "gobl", "gobli", "goblin"]) {
      query.value = typed;
      await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS / 2);
    }
    expect(mocks.from).not.toHaveBeenCalled();
    expect(search.isFetching.value).toBe(true); // still typing reads as searching

    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS);
    expect(mocks.from).toHaveBeenCalledTimes(TABLES_PER_SEARCH);
  });

  it("does not ask for the enabled books until there is something to search (#999 2.15)", async () => {
    // The box is mounted on every page; reading the books at mount cost two
    // requests on every page load before anyone searched.
    const query = ref("");
    mount(() => useGlobalSearch(query));
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS * 2);
    expect(mocks.sourcesActive?.()).toBe(false);

    query.value = "goblin";
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS);
    expect(mocks.sourcesActive?.()).toBe(true);
  });

  it("sends nothing below two letters", async () => {
    const query = ref("g");
    mount(() => useGlobalSearch(query));
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS * 2);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  async function run() {
    const query = ref("goblin");
    const search = mount(() => useGlobalSearch(query));
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS * 2);
    return search;
  }

  const err = { message: "permission denied" };

  it("keeps the groups that succeeded and names the one that failed", async () => {
    mocks.byTable = {
      notes: { data: [{ id: "n1", title: "Goblin lore" }], error: null },
      quests: { data: null, error: err },
    };
    const search = await run();
    expect(search.isError.value).toBe(false);
    expect(search.data.value?.groups.map((g) => g.label)).toEqual(["Notes"]);
    expect(search.data.value?.failedGroups).toEqual(["Quests"]);
    expect(mocks.report).toHaveBeenCalledWith(err, "global-search", { group: "Quests" });
  });

  it("still shows the other monster read when one fails, listing Bestiary once", async () => {
    mocks.byTable = {
      monsters: { data: null, error: err },
      library_monsters: { data: [{ id: "m1", name: "Goblin" }], error: null },
    };
    const search = await run();
    const bestiary = search.data.value?.groups.find((g) => g.label === "Bestiary");
    expect(bestiary?.items.map((i) => i.name)).toEqual(["Goblin"]);
    expect(search.data.value?.failedGroups).toEqual(["Bestiary"]);

    mocks.byTable = {
      monsters: { data: null, error: err },
      library_monsters: { data: null, error: err },
    };
    client.clear();
    const both = await run();
    expect(both.data.value?.failedGroups).toEqual(["Bestiary"]);
  });

  // The homebrew Goblin and the book's Goblin are one hit, not two; a different
  // creature that merely shares a word stays.
  it("lists a custom creature or spell once, hiding the book's entry of the same name in any case", async () => {
    mocks.byTable = {
      monsters: { data: [{ id: "m-mine", name: "Goblin" }], error: null },
      library_monsters: { data: [{ id: "srd_goblin", name: "GOBLIN" }, { id: "srd_boss", name: "Goblin Boss" }], error: null },
      spells: { data: [{ id: "s-mine", name: "Goblin Cheer" }], error: null },
      library_spells: { data: [{ id: "srd_cheer", name: "goblin cheer" }], error: null },
    };
    const groups = (await run()).data.value?.groups;
    expect(groups?.find((g) => g.type === "monster")?.items.map((i) => i.id)).toEqual(["m-mine", "srd_boss"]);
    expect(groups?.find((g) => g.type === "spell")?.items.map((i) => i.id)).toEqual(["s-mine"]);
  });

  // Bug: roll tables were not searched, so a name typed in Look up never found one; the library copy of a table the DM owns showed twice.
  it("finds roll tables, an own table hiding the library one of the same name", async () => {
    mocks.byTable = {
      roll_tables: { data: [{ id: "r-mine", name: "Wild Magic" }], error: null },
      library_roll_tables: { data: [{ id: "grimoire_wild_magic", name: "wild magic" }, { id: "grimoire_road", name: "Wild Road" }], error: null },
    };
    const group = (await run()).data.value?.groups.find((g) => g.type === "roll_table");
    expect(group?.items.map((i) => i.id)).toEqual(["r-mine", "grimoire_road"]);
    expect(group?.items[1].route).toBe("/roll-tables/grimoire_road");
  });

  it("shows at most five creatures", async () => {
    mocks.byTable = {
      monsters: { data: Array.from({ length: 7 }, (_, i) => ({ id: `m${i}`, name: `Goblin ${i}` })), error: null },
    };
    const group = (await run()).data.value?.groups.find((g) => g.type === "monster");
    expect(group?.items).toHaveLength(5);
  });

  it("reports an error only when every read failed", async () => {
    mocks.result = { data: null as unknown as unknown[], error: err };
    const search = await run();
    expect(search.isError.value).toBe(true);
  });
  it("finds factions and names them as their own group", async () => {
    mocks.byTable = { factions: { data: [{ id: "f1", name: "Goblin Court" }], error: null } };
    const search = await run();
    const group = search.data.value?.groups.find((g) => g.type === "faction");
    expect(group?.label).toBe("Factions");
    expect(group?.items[0]).toMatchObject({ route: "/factions/f1", matchedBy: "name" });
  });

  describe("people, party and gods (#1084)", () => {
    it("says what an NPC does and where, reading the home place through the named foreign key", async () => {
      mocks.byTable = {
        npcs: { data: [{ id: "n1", name: "Harl", disguise_name: null, occupation: "Ferryman", location: { name: "Low Crossing" } }], error: null },
      };
      const search = await run();
      const npc = search.data.value?.groups.find((g) => g.type === "npc")?.items[0];
      expect(npc).toMatchObject({ name: "Harl", detail: "Ferryman · Low Crossing", kind: "npc" });
      const select = mocks.calls.find((c) => c.table === "npcs" && c.method === "select");
      expect(String(select?.args[0])).toContain("locations!npcs_location_id_fkey(name)");
    });

    it("leaves the detail off when an NPC has neither a trade nor a home", async () => {
      mocks.byTable = { npcs: { data: [{ id: "n1", name: "Harl", disguise_name: null, occupation: null, location: null }], error: null } };
      const search = await run();
      expect(search.data.value?.groups.find((g) => g.type === "npc")?.items[0].detail).toBeNull();
    });

    it("finds party members and deities as their own groups with routes and details", async () => {
      mocks.byTable = {
        party_members: { data: [{ id: "p1", name: "Goblin Slayer", level: 3, character_classes: [{ class_name: "Fighter", subclass_name: null, levels: 3, is_primary: true, sort_order: 0 }] }], error: null },
        deities: { data: [{ id: "d1", name: "Goblin Mother", titles: "Queen of Warrens", domains: ["Trickery"] }], error: null },
      };
      const groups = (await run()).data.value?.groups;
      expect(groups?.find((g) => g.type === "party_member")?.items[0]).toMatchObject({ route: "/party/p1", detail: "Fighter · level 3", kind: "party_member" });
      expect(groups?.find((g) => g.type === "deity")?.items[0]).toMatchObject({ route: "/deities/d1", detail: "Queen of Warrens · Trickery" });
      expect(groups?.map((g) => g.type)).toEqual(["party_member", "deity"]);
    });

    it("keeps the new groups when meaning hits are merged in", async () => {
      mocks.byTable = {
        npcs: { data: [{ id: "n1", name: "Goblin Bob", disguise_name: null, occupation: null, location: null }], error: null },
        deities: { data: [{ id: "d1", name: "Goblin Mother", titles: null, domains: [] }], error: null },
      };
      mocks.invoke.mockResolvedValue({ data: { hits: [{ kind: "location", id: "l1", name: "Warrens", descriptor: "dark", distance: 0.2 }] }, error: null });
      const query = ref("goblin");
      const search = mount(() => useGlobalSearch(query));
      await vi.advanceTimersByTimeAsync(SEMANTIC_DEBOUNCE_MS * 2);
      expect(search.data.value?.groups.map((g) => g.type)).toEqual(["npc", "location", "deity"]);
    });

    it("limits the read to the kinds asked for, and leaves ties off", async () => {
      const query = ref("who worships goblin");
      mount(() => useGlobalSearch(query, { kinds: ["faction", "location"] }));
      await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS * 2);
      expect([...new Set(mocks.from.mock.calls.map((c) => c[0]))].sort()).toEqual(["factions", "locations"]);
      expect(mocks.rpc).not.toHaveBeenCalled();
    });

    it("drops meaning hits of kinds that were not asked for", async () => {
      mocks.byTable = { factions: { data: [{ id: "f1", name: "Goblin Court" }], error: null } };
      mocks.invoke.mockResolvedValue({ data: { hits: [{ kind: "npc", id: "n9", name: "Gob", descriptor: "x", distance: 0.1 }] }, error: null });
      const query = ref("goblin");
      const search = mount(() => useGlobalSearch(query, { kinds: ["faction"] }));
      await vi.advanceTimersByTimeAsync(SEMANTIC_DEBOUNCE_MS * 2);
      expect(search.data.value?.groups.map((g) => g.type)).toEqual(["faction"]);
    });
  });

  describe("ties by words (#1084)", () => {
    const connection = (over: Record<string, unknown>) => ({
      source: "link", row_id: "r", type: "worships", outward: false, other_kind: "npc", other_id: "n1", other_name: "Brenna",
      other_image: null, note: null, told: null, audience: null, audience_members: null, ai_provenance: null, role: null, status: null, ...over,
    });

    async function ask(text: string) {
      const query = ref(text);
      const search = mount(() => useGlobalSearch(query));
      await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS * 2);
      return search;
    }

    it("lists the far ends of the tie the words name, first, each reading towards the name", async () => {
      mocks.byTable = { deities: { data: [{ id: "d1", name: "The Drowned Lady", titles: null, domains: [] }], error: null } };
      mocks.rpc.mockResolvedValue({
        data: [
          connection({}),
          connection({ row_id: "r2", type: "serves", other_id: "n2", other_name: "Not Worship" }),
          connection({ row_id: "r3", outward: true, other_id: "n3", other_name: "Wrong Way" }),
        ],
        error: null,
      });
      const groups = (await ask("who worships the drowned lady")).data.value?.groups;
      expect(mocks.rpc).toHaveBeenCalledWith("get_connections", { p_kind: "deity", p_id: "d1", p_campaign_id: "campaign-1" });
      expect(groups?.[0]).toMatchObject({ type: "ties", label: "Ties" });
      expect(groups?.[0].items).toEqual([
        expect.objectContaining({ id: "n1", name: "Brenna", kind: "npc", route: "/npcs/n1", tie: "worships The Drowned Lady" }),
      ]);
    });

    it("lists each far end once and no more than eight", async () => {
      mocks.byTable = { deities: { data: [{ id: "d1", name: "The Drowned Lady", titles: null, domains: [] }], error: null } };
      mocks.rpc.mockResolvedValue({
        data: [
          ...Array.from({ length: 10 }, (_, i) => connection({ row_id: `r${i}`, other_id: `n${i}`, other_name: `Person ${i}` })),
          connection({ row_id: "dup", other_id: "n0", other_name: "Person 0" }),
        ],
        error: null,
      });
      const ties = (await ask("who worships the drowned lady")).data.value?.groups[0];
      expect(ties?.items.map((i) => i.id)).toEqual(Array.from({ length: 8 }, (_, i) => `n${i}`));
    });

    it("answers from records too: the members of a faction", async () => {
      mocks.byTable = { factions: { data: [{ id: "f1", name: "The Toll-men" }], error: null } };
      mocks.rpc.mockResolvedValue({
        data: [connection({ source: "membership", type: "member_of", other_name: "Harl", other_id: "n5", role: "Captain" })],
        error: null,
      });
      const groups = (await ask("members of the toll-men")).data.value?.groups;
      expect(groups?.[0].items[0]).toMatchObject({ name: "Harl", tie: "member of The Toll-men" });
    });

    it("sends no tie reads for an ordinary query, and survives a failed one", async () => {
      await ask("goblin");
      expect(mocks.rpc).not.toHaveBeenCalled();

      mocks.byTable = { deities: { data: [{ id: "d1", name: "Lady", titles: null, domains: [] }], error: null } };
      mocks.rpc.mockResolvedValue({ data: null, error: { message: "denied" } });
      const search = await ask("who worships lady");
      expect(search.data.value?.groups.some((g) => g.type === "ties")).toBe(false);
      expect(search.data.value?.groups.some((g) => g.type === "deity")).toBe(true);
      expect(mocks.report).toHaveBeenCalledWith(expect.anything(), "global-search", { group: "Ties" });
    });
  });

  describe("library gating", () => {

    // Rows the search must find, and the foreign ones it must not, per table.
    const book = (id: string, name: string, over: Record<string, unknown> = {}) => ({ id, name, source: "srd-2024", ruleset: "2024", ...over });
    const homebrew = (id: string, over: Record<string, unknown> = {}) => ({
      id, name: `Goblin ${id}`, open5e_import: false, campaign_id: null, user_id: "user-1", ruleset: "2024", ...over,
    });
    const idsIn = async (type: string) => {
      mocks.useFake = true;
      return (await run()).data.value?.groups.find((g) => g.type === type)?.items.map((i) => i.id);
    };

    it("library monsters and spells: a disabled book and the other edition do not come back", async () => {
      mocks.slugs = ["srd-2024", "kp-bestiary"];
      for (const table of ["library_monsters", "library_spells"]) {
        fake.seed(table, [
          book("mine", "Goblin"),
          book("second-book", "Goblin Two", { source: "kp-bestiary" }),
          book("disabled-book", "Goblin Three", { source: "tome-of-beasts" }),
          book("other-edition", "Goblin Four", { ruleset: "2014" }),
        ]);
      }
      expect(await idsIn("monster")).toEqual(["mine", "second-book"]);
      expect(await idsIn("spell")).toEqual(["mine", "second-book"]);
    });

    it("custom monsters and spells: the other edition stays out and a row with no edition fits both", async () => {
      for (const table of ["monsters", "spells"]) {
        fake.seed(table, [homebrew("current"), homebrew("either", { ruleset: null }), homebrew("other-edition", { ruleset: "2014" })]);
      }
      expect(await idsIn("monster")).toEqual(["current", "either"]);
      expect(await idsIn("spell")).toEqual(["current", "either"]);
    });

    it("custom monsters, items and places: this campaign and the caller's globals come back, another campaign's and a stranger's do not", async () => {
      fake.seed("monsters", [
        homebrew("here", { campaign_id: "campaign-1", user_id: "co-dm" }),
        homebrew("mine"),
        homebrew("elsewhere", { campaign_id: "campaign-2" }),
        homebrew("stranger", { user_id: "stranger" }),
        homebrew("imported", { open5e_import: true }),
      ]);
      for (const table of ["items", "locations"]) {
        fake.seed(table, [
          { id: "here", name: "Goblin here", campaign_id: "campaign-1", user_id: "co-dm" },
          { id: "mine", name: "Goblin mine", campaign_id: null, user_id: "user-1" },
          { id: "elsewhere", name: "Goblin elsewhere", campaign_id: "campaign-2", user_id: "user-1" },
          { id: "stranger", name: "Goblin stranger", campaign_id: null, user_id: "stranger" },
        ]);
      }
      expect(await idsIn("monster")).toEqual(["here", "mine"]);
      expect(await idsIn("item")).toEqual(["here", "mine"]);
      expect(await idsIn("location")).toEqual(["here", "mine"]);
    });

    it("npc search matches the disguise name too, so a player-facing alias finds the NPC", async () => {
      fake.seed("npcs", [
        { id: "real", name: "Goblin Bob", disguise_name: null, campaign_id: "campaign-1" },
        { id: "alias", name: "Sir Hale", disguise_name: "Old Goblin Man", campaign_id: "campaign-1" },
        { id: "other-campaign", name: "Goblin Cal", disguise_name: null, campaign_id: "campaign-2" },
        { id: "unrelated", name: "Sir Hale", disguise_name: "Fred", campaign_id: "campaign-1" },
      ]);
      expect(await idsIn("npc")).toEqual(["real", "alias"]);
    });

    it("skips the library reads entirely when no book is enabled", async () => {
      mocks.slugs = [];
      const search = await run();
      expect(mocks.from).not.toHaveBeenCalledWith("library_monsters");
      expect(mocks.from).not.toHaveBeenCalledWith("library_spells");
      expect(mocks.from).toHaveBeenCalledWith("monsters");
      expect(search.data.value?.failedGroups).toEqual([]);
    });

    it("waits for the enabled books before searching", async () => {
      mocks.slugs = null;
      await run();
      expect(mocks.from).not.toHaveBeenCalled();
    });

    it("keeps a different edition from reusing the cached answer", async () => {
      fake.seed("library_monsters", [book("new", "Goblin"), book("old", "Goblin", { ruleset: "2014" })]);
      expect(await idsIn("monster")).toEqual(["new"]);
      mocks.ruleset = "2014";
      expect(await idsIn("monster")).toEqual(["old"]);
    });
  });

  describe("thumbnails", () => {
    it("resolves NPC and library monster art for the rows shown, with the DM's art laid over", async () => {
      mocks.byTable = {
        npcs: { data: [{ id: "n1", name: "Goblin Queen", disguise_name: null, portrait_url: "queen.webp", portrait_focal_point: { x: 40, y: 20 } }], error: null },
        library_monsters: { data: [{ id: "srd_goblin", name: "Goblin", image_url: "canon.webp", portrait_focal_point: null }], error: null },
      };
      mocks.fetchArt.mockResolvedValue({ srd_goblin: { image_url: "mine.webp", cutout_url: null, portrait_focal_point: { x: 10, y: 10 } } });
      const search = await run();
      await vi.advanceTimersByTimeAsync(10);
      expect(search.thumbnails.value).toEqual({
        n1: { src: "queen.webp", focalPoint: { x: 40, y: 20 } },
        srd_goblin: { src: "mine.webp", focalPoint: { x: 10, y: 10 } },
      });
      expect(mocks.fetchArt).toHaveBeenCalledWith("monster", ["srd_goblin"]);
    });

    it("reads nothing when no NPC or monster is on screen", async () => {
      mocks.byTable = { notes: { data: [{ id: "n1", title: "Goblin ledger" }], error: null } };
      const search = await run();
      expect(search.thumbnails.value).toEqual({});
      expect(mocks.fetchArt).not.toHaveBeenCalled();
    });

    it("reports a failed art read and leaves the search untouched", async () => {
      mocks.byTable = { library_monsters: { data: [{ id: "srd_goblin", name: "Goblin", image_url: "c.webp", portrait_focal_point: null }], error: null } };
      const boom = new Error("art down");
      mocks.fetchArt.mockRejectedValue(boom);
      const search = await run();
      await vi.advanceTimersByTimeAsync(10);
      expect(mocks.report).toHaveBeenCalledWith(boom, "search-thumbnails");
      expect(search.thumbnails.value).toEqual({});
      expect(search.data.value?.groups.map((g) => g.type)).toEqual(["monster"]);
    });
  });

  describe("by meaning", () => {
    const hit = (over: Record<string, unknown>) => ({
      kind: "location", id: "l1", name: "The Pulled Sugar Inn", descriptor: "an inn run by a retired performer", distance: 0.2, ...over,
    });

    async function runSemantic() {
      const query = ref("the inn run by a performer");
      const search = mount(() => useGlobalSearch(query));
      await vi.advanceTimersByTimeAsync(SEMANTIC_DEBOUNCE_MS * 2);
      return search;
    }

    it("waits for the longer pause and sends one request", async () => {
      const query = ref("");
      mount(() => useGlobalSearch(query));
      for (const typed of ["the", "the i", "the inn"]) {
        query.value = typed;
        await vi.advanceTimersByTimeAsync(SEMANTIC_DEBOUNCE_MS / 2);
      }
      expect(mocks.invoke).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(SEMANTIC_DEBOUNCE_MS);
      expect(mocks.invoke).toHaveBeenCalledTimes(1);
      expect(mocks.invoke).toHaveBeenCalledWith("search-campaign", { body: { query: "the inn", campaign_id: "campaign-1" } });
    });

    it("merges meaning hits into the groups with their descriptor", async () => {
      mocks.invoke.mockResolvedValue({ data: { hits: [hit({})] }, error: null });
      const search = await runSemantic();
      const locations = search.data.value?.groups.find((g) => g.type === "location");
      expect(locations?.items[0]).toMatchObject({
        name: "The Pulled Sugar Inn",
        descriptor: "an inn run by a retired performer",
        matchedBy: "meaning",
      });
      expect(search.isSemanticPending.value).toBe(false);
    });

    it("is pending while in flight and keyword results are not held back", async () => {
      mocks.byTable = { notes: { data: [{ id: "n1", title: "Inn ledger" }], error: null } };
      mocks.invoke.mockReturnValue(new Promise(() => {}));
      const search = await runSemantic();
      expect(search.isSemanticPending.value).toBe(true);
      expect(search.data.value?.groups.map((g) => g.type)).toEqual(["note"]);
    });

    it.each([
      ["a child account", { data: { hits: [hit({})], unavailable: "child_account" }, error: null }],
      ["a missing vendor", { data: { hits: [], unavailable: "embedding_provider_unavailable" }, error: null }],
      ["a rate limit", { data: { hits: [], unavailable: "rate_limited" }, error: null }],
    ])("adds nothing for %s and reports nothing", async (_name, reply) => {
      mocks.invoke.mockResolvedValue(reply);
      const search = await runSemantic();
      expect(search.data.value?.groups).toEqual([]);
      expect(mocks.report).not.toHaveBeenCalled();
    });

    it("treats a 403 as no hits without reporting", async () => {
      mocks.invoke.mockResolvedValue({ data: null, error: { context: { status: 403 } } });
      const search = await runSemantic();
      expect(search.data.value?.groups).toEqual([]);
      expect(search.isError.value).toBe(false);
      expect(mocks.report).not.toHaveBeenCalled();
    });

    it("reports any other failure and still shows the keyword results", async () => {
      mocks.byTable = { notes: { data: [{ id: "n1", title: "Inn ledger" }], error: null } };
      const boom = { context: { status: 500 } };
      mocks.invoke.mockResolvedValue({ data: null, error: boom });
      const search = await runSemantic();
      expect(mocks.report).toHaveBeenCalledWith(boom, "campaign-search");
      expect(search.isError.value).toBe(false);
      expect(search.data.value?.groups.map((g) => g.type)).toEqual(["note"]);
    });

    it("never fires for a player, a free account, below three letters, or without a campaign", async () => {
      mocks.isDM = false;
      await runSemantic();
      expect(mocks.invoke).not.toHaveBeenCalled();

      mocks.isDM = true;
      mocks.isPro = false;
      const free = await runSemantic();
      expect(mocks.invoke).not.toHaveBeenCalled();
      // Not "searching by meaning" forever: the tier is simply not there.
      expect(free.isSemanticPending.value).toBe(false);
      mocks.isPro = true;

      // A campaign with no AI is searched by words alone (#1449).
      mocks.canSmartSearch = false;
      const wordsOnly = await runSemantic();
      expect(mocks.invoke).not.toHaveBeenCalled();
      expect(wordsOnly.isSemanticPending.value).toBe(false);
      mocks.canSmartSearch = true;

      mocks.isDM = true;
      const short = ref("in");
      mount(() => useGlobalSearch(short));
      await vi.advanceTimersByTimeAsync(SEMANTIC_DEBOUNCE_MS * 2);
      expect(mocks.invoke).not.toHaveBeenCalled();

      mocks.campaignId = null;
      await runSemantic();
      expect(mocks.invoke).not.toHaveBeenCalled();
    });
  });
  describe("Pro upsell", () => {
    async function runUpsell(term = "the pig tavern") {
      const query = ref(term);
      const search = mount(() => useGlobalSearch(query));
      await vi.advanceTimersByTimeAsync(SEMANTIC_DEBOUNCE_MS * 2);
      return search;
    }

    it("shows for a free DM whose search found little by name", async () => {
      mocks.isPro = false;
      mocks.byTable = { notes: { data: [{ id: "n1", title: "Pig ledger" }], error: null } };
      const search = await runUpsell();
      expect(search.showProUpsell.value).toBe(true);
    });

    it("still shows when the name search found exactly the few it counts as little", async () => {
      mocks.isPro = false;
      mocks.byTable = { notes: { data: [{ id: "n1", title: "a" }, { id: "n2", title: "b" }], error: null } };
      expect((await runUpsell("two hits")).showProUpsell.value).toBe(true);
    });

    it("waits for the search that is under way before saying anything", async () => {
      mocks.isPro = false;
      const query = ref("pig");
      const search = mount(() => useGlobalSearch(query));
      await vi.advanceTimersByTimeAsync(SEMANTIC_DEBOUNCE_MS * 2);
      expect(search.showProUpsell.value).toBe(true);

      query.value = "pig tavern";
      await vi.advanceTimersByTimeAsync(10);
      expect(search.showProUpsell.value).toBe(false);
    });

    it("stays quiet for a term too short to be a question", async () => {
      mocks.isPro = false;
      expect((await runUpsell("pi")).showProUpsell.value).toBe(false);
    });

    it("stays away when the name search already found plenty", async () => {
      mocks.isPro = false;
      mocks.byTable = { notes: { data: [{ id: "n1", title: "a" }, { id: "n2", title: "b" }, { id: "n3", title: "c" }], error: null } };
      const search = await runUpsell("plenty");
      expect(search.showProUpsell.value).toBe(false);
    });

    it("never shows to a Pro account, a child, a player, or while the plan loads", async () => {
      expect((await runUpsell("pro account")).showProUpsell.value).toBe(false);

      mocks.isPro = false;
      mocks.isChild = true;
      expect((await runUpsell("child account")).showProUpsell.value).toBe(false);

      mocks.isChild = false;
      mocks.isDM = false;
      expect((await runUpsell("player account")).showProUpsell.value).toBe(false);

      mocks.isDM = true;
      mocks.subscriptionLoading = true;
      expect((await runUpsell("plan loading")).showProUpsell.value).toBe(false);
    });

    it("stays dismissed in this browser once dismissed", async () => {
      mocks.isPro = false;
      const first = await runUpsell("dismiss me");
      expect(first.showProUpsell.value).toBe(true);
      first.dismissProUpsell();
      expect(first.showProUpsell.value).toBe(false);
      await nextTick();
      expect(localStorage.getItem(PRO_UPSELL_DISMISSED_KEY)).toBe("true");
      expect((await runUpsell("another term")).showProUpsell.value).toBe(false);
    });
  });
});
