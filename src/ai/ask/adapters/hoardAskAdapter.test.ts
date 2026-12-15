import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed, ref } from "vue";
import { DND5E_CURRENCY } from "@/systems/dnd5e/currency/dnd5eCurrency";
import type { RolledDraft } from "@/lib/ask/askRoll";

const PLACE = vi.hoisted(() => "3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b");
const mocks = vi.hoisted(() => ({ createLoot: vi.fn(), sendItemDrop: vi.fn(), sendCurrencyDrop: vi.fn(), toastError: vi.fn(), writeText: vi.fn() }));
const state = vi.hoisted(() => ({ levels: [] as number[], campaign: "c1" as string | null }));

vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: state.campaign }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: mocks.toastError, fromError: (e: unknown) => String(e) }) }));
vi.mock("@/composables/currency/useCurrency", () => ({ useCurrency: () => ({ currency: computed(() => DND5E_CURRENCY), formatCoins: () => "" }) }));
vi.mock("@/composables/items/useItemIndex", () => ({
  useItemIndex: () => ({
    isLoading: ref(false),
    data: computed(() => [
      { id: "lib-rare", name: "Rare Thing", rarity: "rare", item_type: "wondrous", bases: null, image_url: null },
      { id: "lib-common", name: "Common Thing", rarity: "common", item_type: "wondrous", bases: null, image_url: null },
    ]),
  }),
}));
vi.mock("@/composables/party/useActiveParty", () => ({ useActiveParty: () => ({ isPending: ref(false), data: computed(() => state.levels.map((level) => ({ level }))) }) }));
vi.mock("@/composables/locations/useLocations", () => ({ useAllLocations: () => ({ isPending: ref(false), data: ref([{ id: PLACE, name: "The Sunken Vault" }]) }) }));
vi.mock("@/composables/quests/useQuestFlow", () => ({ useCreateLootPlacement: () => ({ mutateAsync: mocks.createLoot }) }));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendItemDrop: mocks.sendItemDrop, sendCurrencyDrop: mocks.sendCurrencyDrop }) }));

const { default: useHoardAskAdapter } = await import("./hoardAskAdapter");

const proposal = (inputs: Record<string, unknown>) => ({ proposalId: "p", generator: "hoard", concept: "", inputs });

async function rolled(inputs: Record<string, unknown>, seed = 3): Promise<RolledDraft> {
  const outcome = await useHoardAskAdapter().roll(proposal(inputs), {}, seed);
  if (!outcome.ok || !("draft" in outcome)) throw new Error("expected a draft");
  return outcome.draft;
}

beforeEach(() => {
  for (const m of [mocks.createLoot, mocks.sendItemDrop, mocks.sendCurrencyDrop, mocks.toastError]) m.mockReset();
  mocks.createLoot.mockResolvedValue({});
  mocks.writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(globalThis.navigator, "clipboard", { value: { writeText: mocks.writeText }, configurable: true });
  state.levels = [];
  state.campaign = "c1";
});

describe("the Hoard roll", () => {
  // Bug caught: a roll with no campaign writing or drawing against nothing.
  it("says so with no active campaign", async () => {
    state.campaign = null;
    expect(await useHoardAskAdapter().roll(proposal({ tier: "1" }), {}, 1)).toMatchObject({ ok: false, result: { record: null } });
  });

  // Bug caught: auto ignoring the party (a level 12 party getting tier 1 loot: coins in the hundreds, not thousands).
  it("reads the party's level on auto", async () => {
    state.levels = [12, 12];
    const draft = await rolled({ tier: "auto" });
    expect(draft.parts.find((p) => p.key === "coins")?.source).toBe("Grimoire rule · Tier 3");
  });

  // Bug caught: Create offered with no Where, so a press would write loot to nowhere.
  it("has no Create without a Where, and offers Drop in chat and Copy", async () => {
    const draft = await rolled({ tier: "1" });
    expect(draft.create).toBeUndefined();
    expect(draft.action).toBe("");
    expect(draft.actions?.map((a) => a.label)).toEqual(["Drop in chat", "Copy"]);
  });

  // Bug caught: Drop in chat as one lump, so Need or Greed never applies per item; or coins dropped when there are none.
  it("drops one currency and one item per item, by reference", async () => {
    const draft = await rolled({ tier: "2" });
    const items = draft.parts.filter((p) => p.ref !== undefined);
    const result = await draft.actions?.[0].run(draft.parts);
    expect(result).toMatchObject({ ok: true });
    expect(mocks.sendCurrencyDrop).toHaveBeenCalledTimes(1);
    expect(mocks.sendItemDrop).toHaveBeenCalledTimes(items.length);
    expect(mocks.sendItemDrop.mock.calls[0][1]).toBe(items[0].ref);
  });

  // Bug caught: a failed drop reporting success.
  it("reports a drop that failed", async () => {
    mocks.sendCurrencyDrop.mockRejectedValue(new Error("no"));
    const draft = await rolled({ tier: "1" });
    expect(await draft.actions?.[0].run(draft.parts)).toMatchObject({ ok: false });
  });

  // Bug caught: Copy putting only one row on the clipboard.
  it("copies every row", async () => {
    const draft = await rolled({ tier: "1" });
    await draft.actions?.[1].run(draft.parts);
    const text = mocks.writeText.mock.calls[0][0] as string;
    expect(text).toContain("Coins: ");
    expect(text.split("\n")).toHaveLength(draft.parts.length);
  });
});

describe("Put in <place>", () => {
  // Bug caught: the label not naming the place, or Create missing when Where is set.
  it("names the place on the action when Where is set", async () => {
    const draft = await rolled({ tier: "1", location_id: PLACE });
    expect(draft.action).toBe("Put in The Sunken Vault");
    expect(draft.actions?.map((a) => a.label)).toEqual(["Copy"]);
  });

  // Bug caught: a Where that is not a place in this campaign being written to anyway.
  it("has no Create for a place the campaign does not have", async () => {
    expect((await rolled({ tier: "1", location_id: "11111111-2222-4333-8444-555555555555" })).create).toBeUndefined();
  });

  // Bug caught: the rows written to the wrong home, as the wrong kind, with the library half lost, or as a quest reward.
  it("writes one currency row and an item row each, held at the place as prepared loot", async () => {
    const draft = await rolled({ tier: "2", location_id: PLACE });
    const items = draft.parts.filter((p) => p.ref !== undefined);
    const result = await draft.create?.(draft.parts);
    expect(result).toMatchObject({ record: { type: "location", id: PLACE, name: "The Sunken Vault" }, route: `/locations?at=${PLACE}`, parts: [{ label: "Hoard put in The Sunken Vault", ok: true }] });
    const rows = mocks.createLoot.mock.calls.map((c) => c[0]);
    expect(rows).toHaveLength(1 + items.length);
    expect(rows[0]).toMatchObject({ kind: "currency", location_id: PLACE, campaign_id: "c1", source_type: "prepared", beat_id: null, quest_id: null });
    expect(rows[0].payload.coins).toBeTypeOf("object");
    expect(rows[1]).toMatchObject({ kind: "item", library_item_id: items[0].ref, item_id: null, quantity: 1, location_id: PLACE });
  });

  // Bug caught: a typed-over item written as the rolled one.
  it("writes an item the DM typed over by name, with no item behind it", async () => {
    const draft = await rolled({ tier: "1", location_id: PLACE });
    const parts = draft.parts.map((p) => (p.key === "item1" ? { ...p, value: "A cracked mirror" } : p));
    await draft.create?.(parts);
    expect(mocks.createLoot.mock.calls.map((c) => c[0]).find((r) => r.label === "A cracked mirror")).toMatchObject({ kind: "item", item_id: null, library_item_id: null });
  });

  // Bug caught: a save that throws reporting success, leaving the DM thinking the hoard is placed.
  it("reports a write that failed, without a record", async () => {
    mocks.createLoot.mockRejectedValue(new Error("denied"));
    const draft = await rolled({ tier: "1", location_id: PLACE });
    expect(await draft.create?.(draft.parts)).toMatchObject({ record: null, parts: [{ ok: false }] });
  });
});
