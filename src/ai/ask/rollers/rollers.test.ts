import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed } from "vue";
import type { RollTable } from "@/types/rollTable.types";

const mocks = vi.hoisted(() => ({ createItem: vi.fn(), createPin: vi.fn(), toastError: vi.fn(), fetchQuery: vi.fn(), writeText: vi.fn() }));
const state = vi.hoisted(() => ({ tables: [] as RollTable[], ready: true, failed: false, boards: [] as { id: string }[] }));

vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: mocks.toastError, fromError: (e: unknown) => String(e) }) }));
vi.mock("@/composables/ask/useFamiliarTables", () => ({
  useFamiliarTables: () => ({ resolve: (id: string) => state.tables.find((t) => t.id === id) ?? null, ready: computed(() => state.ready), failed: computed(() => state.failed) }),
}));
vi.mock("@/composables/items/useItems", () => ({ useCreateItem: () => ({ mutateAsync: mocks.createItem }) }));
vi.mock("@/composables/noticeBoards/useNoticeBoards", () => ({
  fetchNoticeBoards: vi.fn(),
  useCreateNoticeBoardPin: () => ({ mutateAsync: mocks.createPin }),
}));
vi.mock("@tanstack/vue-query", () => ({ useQueryClient: () => ({ fetchQuery: mocks.fetchQuery }) }));

const { useTrinketRoller } = await import("./useTrinketRoller");
const { useRumourRoller } = await import("./useRumourRoller");
const { useRumourPin } = await import("./useRumourPin");

const die = (id: string, labels: string[]): RollTable =>
  ({ id, name: id, dice: `1d${labels.length}`, entries: labels.map((label, i) => ({ id: `${id}${i}`, min: i + 1, max: i + 1, label })) }) as unknown as RollTable;

beforeEach(() => {
  mocks.createItem.mockReset().mockResolvedValue({ id: "i1", name: "A brass whistle" });
  mocks.createPin.mockReset().mockResolvedValue({});
  mocks.toastError.mockReset();
  mocks.fetchQuery.mockReset().mockImplementation(async () => state.boards);
  state.ready = true;
  state.failed = false;
  state.boards = [];
  state.tables = [die("grimoire_tables_trinkets", ["A brass whistle", "A pressed flower, still blue"]), die("grimoire_tables_rumours", ["They say the well sings", "The miller owes the tax collector"])];
  Object.defineProperty(globalThis.navigator, "clipboard", { value: { writeText: mocks.writeText.mockReset().mockResolvedValue(undefined) }, configurable: true });
});

async function drafted<T extends { roll(seed: number): Promise<unknown> }>(roller: T, seed = 2) {
  const outcome = (await roller.roll(seed)) as { ok: boolean; draft: import("@/lib/ask/askRoll").RolledDraft };
  if (!outcome.ok) throw new Error("expected a draft");
  return outcome.draft;
}

describe("Trinket", () => {
  // Bug caught: a campaign without the book getting an empty preview instead of the "Switch it on" ask.
  it("asks for the Tables book when the trinkets table is not switched on", async () => {
    state.tables = [];
    expect(await useTrinketRoller().roll(1)).toEqual({ ok: false, needsBook: { slug: "grimoire-tables", title: "Grimoire Tables" } });
  });

  // Bug caught: a read that never lands leaving the card waiting forever.
  it("says so when the tables could not be read", async () => {
    state.ready = false;
    state.failed = true;
    expect(await useTrinketRoller().roll(1)).toMatchObject({ ok: false, result: { record: null } });
  });

  it("rolls one part, the same for the same seed", async () => {
    const a = await drafted(useTrinketRoller(), 4);
    const b = await drafted(useTrinketRoller(), 4);
    expect(a.parts).toEqual(b.parts);
    expect(a.parts).toHaveLength(1);
    expect(a.parts[0]).toMatchObject({ key: "trinket", label: "Trinket", rollable: true, source: "Grimoire Tables · grimoire_tables_trinkets" });
  });

  // Bug caught: Create writing the first roll, not what the DM typed over it.
  it("adds the line as it stands as a mundane item with no AI provenance, and opens it in the vault", async () => {
    const draft = await drafted(useTrinketRoller());
    const result = await draft.create?.([{ ...draft.parts[0], value: "A pressed flower, still blue" }]);
    expect(mocks.createItem.mock.calls[0][0]).toMatchObject({ campaign_id: "c1", name: "A pressed flower, still blue", description: "A pressed flower, still blue", rarity: "mundane", ai_provenance: null });
    expect(result).toMatchObject({ record: { type: "item", id: "i1" }, route: "/vault/i1" });
  });

  it("reports a refused save as a failed part with no record", async () => {
    mocks.createItem.mockRejectedValue(new Error("quota_exceeded"));
    const draft = await drafted(useTrinketRoller());
    expect(await draft.create?.(draft.parts)).toMatchObject({ record: null, parts: [{ ok: false, error: "You have reached your limit of items on this plan." }] });
  });

  // Bug caught: a failed clipboard write swallowed, so Copy looked like it worked.
  it("Copy puts the line on the clipboard, and toasts when the clipboard refuses", async () => {
    const draft = await drafted(useTrinketRoller());
    expect(await draft.actions?.[0].run(draft.parts)).toMatchObject({ ok: true });
    expect(mocks.writeText).toHaveBeenCalledWith(draft.parts[0].value);
    mocks.writeText.mockRejectedValue(new Error("denied"));
    expect(await draft.actions?.[0].run(draft.parts)).toMatchObject({ ok: false });
    expect(mocks.toastError).toHaveBeenCalled();
  });
});

describe("Rumour", () => {
  it("asks for the Tables book when the rumours table is not switched on", async () => {
    state.tables = [];
    expect(await useRumourRoller().roll(1)).toMatchObject({ ok: false, needsBook: { slug: "grimoire-tables" } });
  });

  // Bug caught: Create drawn on a rumour that makes no record.
  it("has no Create: a rumour is copied or pinned", async () => {
    const draft = await drafted(useRumourRoller());
    expect(draft.create).toBeUndefined();
    expect(draft.action).toBe("");
    expect(draft.actions?.map((a) => a.label)).toEqual(["Copy"]);
  });

  // Bug caught: Pin drawn with several boards and no way to say which one, or never drawn for the single board.
  it("offers Pin only when there is exactly one notice board, and pins to it as a draft note", async () => {
    state.boards = [{ id: "b1" }];
    const draft = await drafted(useRumourRoller());
    const pin = draft.actions?.find((a) => a.label === "Pin to the notice board");
    expect(pin).toBeDefined();
    expect(await pin?.run(draft.parts)).toMatchObject({ ok: true });
    expect(mocks.createPin).toHaveBeenCalledWith({ campaign_id: "c1", board_id: "b1", style: "note", body: draft.parts[0].value, status: "draft" });

    state.boards = [{ id: "b1" }, { id: "b2" }];
    expect((await drafted(useRumourRoller())).actions?.map((a) => a.label)).toEqual(["Copy"]);
  });

  it("pinRumour names the board it was asked for, and reports a refused pin as a failed part", async () => {
    mocks.createPin.mockRejectedValue(new Error("no"));
    expect(await useRumourPin().pinRumour("b2", "text")).toMatchObject({ ok: false, error: "no" });
    expect(mocks.createPin.mock.calls[0][0]).toMatchObject({ board_id: "b2", body: "text" });
  });
});
