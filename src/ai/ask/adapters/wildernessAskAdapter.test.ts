import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed } from "vue";
import type { AskProposal } from "@edge-shared/agent/askContract";
import { BOOK_TABLE } from "@/lib/rollTables/tablesBook";
import type { RollTable } from "@/types/rollTable.types";
import { isRollOnlyAdapter } from "@/lib/ask/askAdapter";

const WOLF = { kind: "monster", id: "srd_wolf" };
const tableOf = (id: string, linked: boolean) =>
  ({
    id, name: `Wilderness: ${id.split("_").pop()}`, dice: "1d1",
    entries: [{ id: "e", min: 1, max: 1, label: "Wolves shadow a hunter", ...(linked ? { ref: WOLF } : {}) }],
  }) as unknown as RollTable;

const state = vi.hoisted(() => ({
  tables: new Map<string, unknown>(),
  bestiary: [] as { id: string; name: string }[],
  places: [] as Record<string, unknown>[],
  save: vi.fn(),
}));

vi.mock("@/composables/ask/useFamiliarTables", () => ({
  useFamiliarTables: () => ({ ready: { value: true }, failed: { value: false }, resolve: (id: string) => state.tables.get(id) ?? null }),
}));
vi.mock("@/composables/locations/useLocations", () => ({ useAllLocations: () => ({ data: computed(() => state.places) }) }));
vi.mock("@/composables/monsters/useMonsterIndex", () => ({ useMonsterIndex: () => ({ data: computed(() => state.bestiary) }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: () => "x" }) }));
vi.mock("@/composables/encounters/useGenerateEncounter", () => ({ useGenerateEncounter: () => ({ saveStartedEncounter: state.save }) }));

const { default: useWildernessAskAdapter } = await import("./wildernessAskAdapter");

const proposal = (inputs: Record<string, unknown> = {}): AskProposal => ({ proposalId: "p", generator: "wilderness", concept: "", inputs });
const place = (over: Record<string, unknown> = {}) => ({ id: "3f2c1a9e-5b7d-4c1e-8a41-0d6b9e2f7a10", name: "The Old Wood", parent_id: null, terrain: "forest", climate: null, ...over });

async function rolled(inputs: Record<string, unknown> = { terrain: "forest" }, choices?: Record<string, boolean>) {
  const outcome = await useWildernessAskAdapter().roll(proposal(inputs), choices, 4);
  if (!outcome.ok || !("draft" in outcome)) throw new Error("expected a draft");
  return outcome.draft;
}

describe("useWildernessAskAdapter", () => {
  beforeEach(() => {
    state.tables = new Map([[BOOK_TABLE.wilderness.forest, tableOf(BOOK_TABLE.wilderness.forest, true)], [BOOK_TABLE.wilderness.desert, tableOf(BOOK_TABLE.wilderness.desert, true)]]);
    state.bestiary = [{ id: "srd_wolf", name: "Wolf" }];
    state.places = [place()];
    state.save.mockReset().mockResolvedValue({ id: "enc-1", name: "Wolves shadow a hunter" });
  });

  it("is roll-only", () => {
    expect(isRollOnlyAdapter(useWildernessAskAdapter())).toBe(true);
  });

  // Bug caught: Roll guessing a habitat for a place that names none instead of asking the DM.
  it("asks for a habitat when neither the card nor the place gives one", async () => {
    state.places = [place({ terrain: "plains" })];
    const outcome = await useWildernessAskAdapter().roll(proposal({ location_id: "3f2c1a9e-5b7d-4c1e-8a41-0d6b9e2f7a10" }), undefined, 1);
    expect(outcome).toMatchObject({ ok: false, result: { record: null, parts: [{ ok: false, error: expect.stringContaining("habitat") }] } });
  });

  // Bug caught: the place's habitat winning over the card's; or a place the DM unticked still setting it.
  it("rolls the card's habitat over the place's, and the place's over nothing", async () => {
    state.places = [place({ terrain: "forest" })];
    const fromCard = await rolled({ terrain: "desert", location_id: "3f2c1a9e-5b7d-4c1e-8a41-0d6b9e2f7a10" });
    expect(fromCard.parts[0]!.source).toContain("desert");
    const fromPlace = await rolled({ location_id: "3f2c1a9e-5b7d-4c1e-8a41-0d6b9e2f7a10" });
    expect(fromPlace.parts[0]!.source).toContain("forest");
    const unticked = await useWildernessAskAdapter().roll(proposal({ location_id: "3f2c1a9e-5b7d-4c1e-8a41-0d6b9e2f7a10" }), { location_id: false }, 1);
    expect(unticked).toMatchObject({ ok: false });
  });

  it("quotes the habitat it would roll and the place, free", () => {
    const quote = useWildernessAskAdapter().quote(proposal({ location_id: "3f2c1a9e-5b7d-4c1e-8a41-0d6b9e2f7a10" }), {});
    expect(quote).toMatchObject({ total: 0, block: null });
    expect(quote.lines.map((l) => `${l.label}=${l.value}`)).toEqual(["In=The Old Wood", "Habitat=Forest"]);
  });

  // Bug caught: Create saving a provenance, an unplaced encounter, or no combatant line.
  it("Start this as an encounter saves one combatant line of the monster, in the place, with no provenance", async () => {
    const draft = await rolled({ terrain: "forest", location_id: "3f2c1a9e-5b7d-4c1e-8a41-0d6b9e2f7a10" });
    draft.parts = draft.parts.map((p) => (p.key === "how_many" ? { ...p, value: "2" } : p));
    const made = await draft.create!(draft.parts);
    expect(state.save).toHaveBeenCalledWith(expect.objectContaining({ locationId: "3f2c1a9e-5b7d-4c1e-8a41-0d6b9e2f7a10", provenance: null, combatants: [expect.objectContaining({ monster_id: "srd_wolf", count: 2 })] }));
    expect(made).toMatchObject({ record: { type: "encounter", id: "enc-1" }, route: "/encounters/enc-1", parts: [{ label: "Encounter ready", ok: true }] });
  });

  // Bug caught: the place saved on the encounter although the DM unticked it.
  it("an unticked place is not the encounter's place", async () => {
    state.places = [place()];
    const draft = await rolled({ terrain: "forest", location_id: "3f2c1a9e-5b7d-4c1e-8a41-0d6b9e2f7a10" }, { location_id: false });
    await draft.create!(draft.parts);
    expect(state.save).toHaveBeenCalledWith(expect.objectContaining({ locationId: null }));
    expect(draft.fleshOut!(draft.parts).inputs).toEqual({});
  });

  // Bug caught: an entry with no link, or a monster in an off book, still creating an encounter.
  it("saves nothing for an entry with no link, or a monster the campaign cannot see", async () => {
    state.tables.set(BOOK_TABLE.wilderness.forest, tableOf(BOOK_TABLE.wilderness.forest, false));
    const unlinked = await rolled();
    expect(await unlinked.create!(unlinked.parts)).toMatchObject({ record: null });
    state.tables.set(BOOK_TABLE.wilderness.forest, tableOf(BOOK_TABLE.wilderness.forest, true));
    state.bestiary = [];
    const hidden = await rolled();
    expect(await hidden.create!(hidden.parts)).toMatchObject({ record: null });
    expect(state.save).not.toHaveBeenCalled();
  });

  // Bug caught: a failed save throwing out of Create (the card treats a throw as a save of unknown outcome).
  it("a save that fails resolves with a failed part and no record", async () => {
    state.save.mockRejectedValue(new Error("The party has not loaded yet."));
    const draft = await rolled();
    expect(await draft.create!(draft.parts)).toMatchObject({ record: null, parts: [{ ok: false, error: "The party has not loaded yet." }] });
  });

  it("offers Copy, and the hand-off to the encounter card with the situation as the concept", async () => {
    const draft = await rolled({ terrain: "forest", location_id: "3f2c1a9e-5b7d-4c1e-8a41-0d6b9e2f7a10" });
    expect(draft.actions?.map((a) => a.label)).toEqual(["Copy"]);
    expect(draft.fleshOut!(draft.parts)).toEqual({ generator: "encounter", concept: "Wolves shadow a hunter", inputs: { location_id: "3f2c1a9e-5b7d-4c1e-8a41-0d6b9e2f7a10" } });
  });

  it("asks for the book when the habitat's table is not switched on", async () => {
    state.tables.clear();
    const outcome = await useWildernessAskAdapter().roll(proposal({ terrain: "forest" }), undefined, 1);
    expect(outcome).toMatchObject({ ok: false, needsBook: expect.anything() });
  });
});
