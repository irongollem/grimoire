import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed } from "vue";
import type { AskProposal } from "@edge-shared/agent/askContract";
import { isRollOnlyAdapter } from "@/lib/ask/askAdapter";

const mocks = vi.hoisted(() => ({
  createLocation: vi.fn(),
  updateLocation: vi.fn(),
  createNpc: vi.fn(),
  addStoreItems: vi.fn(),
}));
const state = vi.hoisted(() => ({
  locations: undefined as { id: string; name: string; parent_id: string | null; terrain: string | null; climate: string | null; location_type: string | null }[] | undefined,
  npcs: undefined as { id: string; name: string }[] | undefined,
  itemsLoading: false,
  items: undefined as { id: string; name: string; conceptual_key: string | null; source_document_key: string | null; bases: null }[] | undefined,
  tables: [] as { id: string; name: string; dice: string | null; entries: unknown[]; name_patterns?: string[] | null }[],
}));

vi.mock("@/stores/campaign", () => ({
  useCampaignStore: () => ({ activeCampaignId: "c1", activeCampaign: { name: "Late in the Kind Country" } }),
}));
vi.mock("@/stores/ui/ask", () => ({ useAskUiStore: () => ({ nameEra: "late medieval" }) }));
vi.mock("@/composables/canon/useCampaignPeoples", () => ({ useCampaignPeoples: () => ({ peoples: { value: [] } }) }));
vi.mock("@/composables/rules/useSpecies", () => ({ useCampaignSpecies: () => ({ data: computed(() => []) }) }));
vi.mock("@/composables/ask/useFamiliarTables", () => ({
  useFamiliarTables: () => ({
    own: computed(() => []), library: computed(() => state.tables), resolve: (id: string) => state.tables.find((t) => t.id === id) ?? null,
    ready: computed(() => true), failed: computed(() => false),
  }),
}));
vi.mock("@/composables/locations/useLocations", () => ({
  useAllLocations: () => ({ data: { get value() { return state.locations; } } }),
  useCreateLocation: () => ({ mutateAsync: mocks.createLocation }),
  useUpdateLocation: () => ({ mutateAsync: mocks.updateLocation }),
}));
vi.mock("@/composables/factions/useFactions", () => ({ useAllFactions: () => ({ data: { value: [] } }) }));
vi.mock("@/composables/npcs/useNpcs", () => ({
  useNpcs: () => ({ data: { get value() { return state.npcs; } } }),
  useCreateNpcInCampaign: () => ({ mutateAsync: mocks.createNpc }),
}));
vi.mock("@/composables/items/useStoreItems", () => ({ useAddStoreItems: () => ({ mutateAsync: mocks.addStoreItems }) }));
vi.mock("@/composables/items/useItemIndex", () => ({ useItemIndex: () => ({ data: { get value() { return state.items; } }, isLoading: { get value() { return state.itemsLoading; } } }) }));

const { default: useTavernAskAdapter, usePlaceRollAdapter } = await import("./tavernAskAdapter");
const { default: useShopAskAdapter } = await import("./shopAskAdapter");
const { BOOK_TABLE } = await import("@/lib/rollTables/tablesBook");

const PARENT = "00000000-0000-4000-8000-0000000000d1";
const KEEPER = "00000000-0000-4000-8000-0000000000b1";
const proposal = (generator: string, inputs: Record<string, unknown> = {}): AskProposal => ({ proposalId: "p1", generator, concept: "", inputs });
const dieTable = (id: string, labels: string[], extra: (i: number) => object = () => ({})) => ({
  id, name: id, dice: `1d${labels.length}`, entries: labels.map((label, i) => ({ id: `${id}${i}`, min: i + 1, max: i + 1, label, ...extra(i) })),
});

async function drafted(kind: "tavern" | "shop", inputs: Record<string, unknown> = {}, choices?: Record<string, boolean>) {
  const outcome = await usePlaceRollAdapter(kind).roll(proposal(kind, inputs), choices, 5);
  if (!outcome.ok) throw new Error(`expected a draft: ${JSON.stringify(outcome)}`);
  return outcome.draft;
}

describe("the Tavern and Shop roll adapter", () => {
  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockReset());
    mocks.createLocation.mockResolvedValue({ id: "place-1" });
    mocks.createNpc.mockResolvedValue({ id: "npc-1" });
    mocks.updateLocation.mockResolvedValue({});
    mocks.addStoreItems.mockResolvedValue(undefined);
    state.locations = [{ id: PARENT, name: "Harrow", parent_id: null, terrain: null, climate: null, location_type: "city" }];
    state.npcs = [{ id: KEEPER, name: "Mira Venn" }];
    state.items = [
      { id: "i-candle", name: "Candle", conceptual_key: "candle", source_document_key: "grimoire-bundled", bases: null },
      { id: "i-rope", name: "Rope, Hempen (50 feet)", conceptual_key: "rope_hempen_50_feet", source_document_key: "grimoire-bundled", bases: null },
    ];
    const words = (stem: string) => Array.from({ length: 6 }, (_, i) => `${stem}${i}`);
    state.tables = [
      ...["occupations", "quirks", "voices", "wants", "backstory_hooks"].map((stem) => dieTable(`grimoire_tables_${stem}`, words(stem))),
      dieTable(BOOK_TABLE.tavernNameFirst, words("First")),
      dieTable(BOOK_TABLE.tavernNameSecond, words("Second")),
      dieTable(BOOK_TABLE.tavernFeatures, words("A feature")),
      dieTable(BOOK_TABLE.shopKinds, ["Chandler: candles, rope"], () => ({ stock: ["candle", "rope_hempen_50_feet", "oil_flask"] })),
      dieTable(BOOK_TABLE.shopQuirks, words("quirk")),
      {
        id: "culture-1", name: "Plain", dice: null, name_patterns: ["family"],
        entries: [...["al", "be", "co", "da"].map((label) => ({ id: label, label, weight: 1, min: 1, max: 1, slot: "start" })), ...["rin", "mon", "vel"].map((label) => ({ id: label, label, weight: 1, min: 1, max: 1, slot: "end" }))],
      },
    ];
  });

  // Bug caught: an adapter with a `run`, so the card would draw a gilt button that spends credits on a generator with no AI route.
  it("answers to its own id and can only be rolled", () => {
    expect(useTavernAskAdapter().id).toBe("tavern");
    expect(useShopAskAdapter().id).toBe("shop");
    expect(isRollOnlyAdapter(useShopAskAdapter())).toBe(true);
  });

  describe("the AI route", () => {
    // Bug caught: the Location card opened without the place or keeper the card named, or as the wrong kind of place.
    it.each([["tavern", "tavern"], ["shop", "store"]] as const)("%s hands the Location card its kind, place and keeper", (kind, type) => {
      const route = usePlaceRollAdapter(kind).aiRoute;
      expect(route?.generator).toBe("location");
      expect(route?.handOff(proposal(kind, { parent_id: PARENT, keeper_npc_id: KEEPER })).inputs).toEqual({ location_type: type, parent_id: PARENT, keeper_npc_id: KEEPER });
      expect(route?.handOff(proposal(kind, {})).inputs).toEqual({ location_type: type });
    });
  });

  describe("quote", () => {
    // Bug caught: the quote pricing a free roll, or asking to read places the proposal does not name.
    it("is free and names the kind of place, where it sits and who keeps it, each tie a yes or no", () => {
      const quote = useTavernAskAdapter().quote(proposal("tavern", { parent_id: PARENT, keeper_npc_id: KEEPER }), {});
      expect(quote.total).toBe(0);
      expect(quote.lines.map((l) => [l.label, l.value, l.choice?.on])).toEqual([["Kind", "Tavern", undefined], ["Inside", "Harrow", true], ["Kept by", "Mira Venn", true]]);
    });

    it("says it is still reading the places while they load", () => {
      state.locations = undefined;
      expect(useTavernAskAdapter().quote(proposal("tavern", { parent_id: PARENT }), {}).block).toMatchObject({ reason: "missing" });
    });
  });

  describe("a rolled tavern", () => {
    // Bug caught: the place saved as another kind, under the wrong parent, or as if a model wrote it (ruling Q3).
    it("is saved as a tavern under the card's Where, with no provenance, the feature in its description", async () => {
      const draft = await drafted("tavern", { parent_id: PARENT });
      const result = await draft.create?.(draft.parts);
      const saved = mocks.createLocation.mock.calls[0][0];
      expect(saved).toMatchObject({ location_type: "tavern", parent_id: PARENT, ai_provenance: null, npc_owner_id: null, audience: "nobody" });
      expect(JSON.stringify(saved.description)).toContain(draft.parts.find((p) => p.key === "feature")!.value);
      expect(saved.name).toMatch(/^The First\d Second\d$/);
      expect(result).toMatchObject({ record: { type: "location", id: "place-1", name: saved.name }, route: expect.stringContaining("place-1") });
      expect(result?.parts.reduce((sum, p) => sum + p.credits, 0)).toBe(0);
    });

    // Bug caught: the AI route of a rolled tavern handing the rows to a card that cannot run (generator stays "tavern"), or forgetting the kind and the keeper.
    it("hands the rolled tavern to the Location card with its kind, place and keeper", async () => {
      const draft = await drafted("tavern", { parent_id: PARENT, keeper_npc_id: KEEPER });
      expect(draft.fleshOut?.(draft.parts)).toMatchObject({ generator: "location", inputs: { location_type: "tavern", parent_id: PARENT, keeper_npc_id: KEEPER } });
    });

    // Bug caught: the keeper made but never linked, so the Atlas shows a tavern with nobody keeping it.
    it("makes the rolled keeper a person standing in the new place and links them as its keeper", async () => {
      const draft = await drafted("tavern");
      const result = await draft.create?.(draft.parts);
      expect(mocks.createNpc.mock.calls[0][0]).toMatchObject({ location_id: "place-1", campaign_id: "c1", ai_provenance: null });
      expect(mocks.updateLocation).toHaveBeenCalledWith({ id: "place-1", update: { npc_owner_id: "npc-1" } });
      expect(result?.parts.map((p) => p.label)).toContain(`Keeper: ${mocks.createNpc.mock.calls[0][0].name}`);
    });

    // Bug caught: the NPC picked on the card made again as a new person (a duplicate), or not linked.
    it("keeps the NPC the card named as the keeper, without making a person", async () => {
      const draft = await drafted("tavern", { keeper_npc_id: KEEPER });
      expect(draft.parts.find((p) => p.key === "keeper")).toMatchObject({ value: "Mira Venn", rollable: false });
      await draft.create?.(draft.parts);
      expect(mocks.createNpc).not.toHaveBeenCalled();
      expect(mocks.createLocation.mock.calls[0][0].npc_owner_id).toBe(KEEPER);
    });

    // Bug caught: a "no" on the tie to the place still filing the tavern under it (the card's yes or no ignored).
    it("leaves the place at the top when the tie to Where is unticked", async () => {
      const draft = await drafted("tavern", { parent_id: PARENT }, { parent_id: false });
      await draft.create?.(draft.parts);
      expect(mocks.createLocation.mock.calls[0][0].parent_id).toBeNull();
    });

    // Bug caught: a tavern with no keeper (the row emptied) still creating a person from the empty text.
    it("makes no person when the keeper row is emptied", async () => {
      const draft = await drafted("tavern");
      await draft.create?.(draft.parts.map((p) => (p.key === "keeper" ? { ...p, value: "" } : p)));
      expect(mocks.createNpc).not.toHaveBeenCalled();
      expect(mocks.updateLocation).not.toHaveBeenCalled();
    });

    // Bug caught: a keeper that fails to save losing the place, or the place failing silently with the keeper reported as saved.
    it("is saved without its keeper when the keeper fails, and says so", async () => {
      mocks.createNpc.mockRejectedValue(new Error("boom"));
      const draft = await drafted("tavern");
      const result = await draft.create?.(draft.parts);
      expect(result?.record).toMatchObject({ id: "place-1" });
      expect(result?.parts.find((p) => !p.ok)).toMatchObject({ label: "Keeper", error: expect.stringContaining("boom") });
      expect(result?.parts.find((p) => !p.ok)?.error).toContain("without its keeper");
      expect(mocks.updateLocation).not.toHaveBeenCalled();
    });

    // Bug caught: a keeper that was made but not linked reported as "saved without its keeper" though they stand in the place.
    it("says the keeper is saved but not linked when only the link to the place fails", async () => {
      mocks.updateLocation.mockRejectedValue(new Error("link boom"));
      const draft = await drafted("tavern");
      const result = await draft.create?.(draft.parts);
      expect(mocks.createNpc).toHaveBeenCalled();
      const failed = result?.parts.filter((p) => !p.ok) ?? [];
      expect(failed).toHaveLength(1);
      expect(failed[0].error).toContain("saved but not linked");
      expect(failed[0].error).not.toContain("without its keeper");
    });

    // Bug caught: a failed place save (the plan's limit) throwing, or reporting a record, so the card shows a saved tavern that is not.
    it("reports a failed save as a result with no record, the plan's limit in words", async () => {
      mocks.createLocation.mockRejectedValue(new Error("quota_exceeded: places"));
      const draft = await drafted("tavern");
      const result = await draft.create?.(draft.parts);
      expect(result?.record).toBeNull();
      expect(mocks.createNpc).not.toHaveBeenCalled();
    });
  });

  describe("a rolled shop", () => {
    // Bug caught: the shop saved as a tavern (or a generic place), or its kind and quirk lost from the description.
    it("is saved as a store with the kind and the quirk in its description", async () => {
      const draft = await drafted("shop");
      await draft.create?.(draft.parts);
      const saved = mocks.createLocation.mock.calls[0][0];
      expect(saved).toMatchObject({ location_type: "store", ai_provenance: null });
      expect(JSON.stringify(saved.description)).toContain("Chandler.");
      expect(saved.name).toMatch(/'s Chandler$/);
    });

    // Bug caught: the stock never written, or written for an item the campaign's books do not hold (oil_flask is not in them).
    it("adds the kind's stock the campaign's books hold, as catalogue rows of the new shop, in draft order", async () => {
      const draft = await drafted("shop");
      expect(draft.parts.find((p) => p.key === "stock")?.value).toBe("Candle, Rope, Hempen (50 feet)");
      await draft.create?.(draft.parts);
      expect(mocks.addStoreItems).toHaveBeenCalledWith([
        { location_id: "place-1", item_id: null, library_item_id: "i-candle", base_library_item_id: null },
        { location_id: "place-1", item_id: null, library_item_id: "i-rope", base_library_item_id: null },
      ]);
    });

    // Bug caught: an empty insert (or a failure) when none of the stock is in the campaign's books, instead of a shop with no stock.
    it("adds nothing when no stock resolves, and says to add some from the shop's page", async () => {
      state.items = [];
      const draft = await drafted("shop");
      expect(draft.parts.find((p) => p.key === "stock")?.value).toBe("Add stock from the shop's page");
      const result = await draft.create?.(draft.parts);
      expect(mocks.addStoreItems).not.toHaveBeenCalled();
      expect(result?.parts.some((p) => !p.ok)).toBe(false);
    });

    // Bug caught: a stock failure losing the shop the DM just made.
    it("is saved without its stock when the stock fails, and says so", async () => {
      mocks.addStoreItems.mockRejectedValue(new Error("nope"));
      const draft = await drafted("shop");
      const result = await draft.create?.(draft.parts);
      expect(result?.record).toMatchObject({ id: "place-1" });
      expect(result?.parts.find((p) => p.label === "Stock")).toMatchObject({ ok: false });
    });

    // Bug caught: a campaign without the Tables book rolling blank rows instead of asking to switch it on.
    it("asks for the book when the tables are not switched on", async () => {
      state.tables = [];
      expect(await usePlaceRollAdapter("shop").roll(proposal("shop"), undefined, 1)).toEqual({ ok: false, needsBook: { slug: "grimoire-tables", title: "Grimoire Tables" } });
    });
  });
});
