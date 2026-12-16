import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed, ref } from "vue";
import { DND5E_CURRENCY } from "@/systems/dnd5e/currency/dnd5eCurrency";
import type { RolledDraft } from "@/lib/ask/askRoll";

const PLACE = vi.hoisted(() => "3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b");
const mocks = vi.hoisted(() => ({ createLoot: vi.fn(), giveItem: vi.fn(), ask: vi.fn(), sendCurrencyDrop: vi.fn(), toastError: vi.fn(), writeText: vi.fn() }));
const state = vi.hoisted(() => ({ levels: [] as number[], campaign: "c1" as string | null, asks: false }));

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
vi.mock("@/composables/quests/useQuestFlow", () => ({ useCreateLootPlacements: () => ({ mutateAsync: mocks.createLoot }) }));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendCurrencyDrop: mocks.sendCurrencyDrop }) }));
vi.mock("@/composables/campaign/useGiveLoot", () => ({ useGiveLoot: () => ({ giveItem: mocks.giveItem }) }));
vi.mock("@/composables/campaign/useLootDropChoice", () => ({
  useLootDropChoice: () => ({ ask: mocks.ask }),
  useLootDropPolicy: () => ({ asks: computed(() => state.asks) }),
}));

const { default: useHoardAskAdapter } = await import("./hoardAskAdapter");

const proposal = (inputs: Record<string, unknown>) => ({ proposalId: "p", generator: "hoard", concept: "", inputs });

async function rolled(inputs: Record<string, unknown>, seed = 3): Promise<RolledDraft> {
  const outcome = await useHoardAskAdapter().roll(proposal(inputs), {}, seed);
  if (!outcome.ok || !("draft" in outcome)) throw new Error("expected a draft");
  return outcome.draft;
}

beforeEach(() => {
  for (const m of [mocks.createLoot, mocks.giveItem, mocks.ask, mocks.sendCurrencyDrop, mocks.toastError]) m.mockReset();
  mocks.giveItem.mockResolvedValue(true);
  state.asks = false;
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

  // Bug caught: Drop in chat as one lump, so Need or Greed never applies per item; or the item's rarity and picture lost.
  it("drops one currency and gives each item once, free when the rule does not ask, with rarity and picture", async () => {
    const draft = await rolled({ tier: "2" });
    const items = draft.parts.filter((p) => p.ref !== undefined);
    const result = await draft.actions?.[0].run(draft.parts);
    expect(result).toMatchObject({ ok: true });
    expect(mocks.sendCurrencyDrop).toHaveBeenCalledTimes(1);
    expect(mocks.ask).not.toHaveBeenCalled();
    expect(mocks.giveItem).toHaveBeenCalledTimes(items.length);
    const [descriptor, target, quantity] = mocks.giveItem.mock.calls[0];
    expect(descriptor).toMatchObject({ itemRef: items[0].ref, quantity: 1, imageUrl: null, isContainer: false });
    expect(["rare", "common"]).toContain(descriptor.rarity);
    expect(target).toEqual({ mode: "free" });
    expect(quantity).toBe(1);
  });

  // Bug caught: the DM's Need or Greed choice skipped, or a give to one hero sent as a free drop.
  it("asks per item where the rule asks, and gives as the DM chose", async () => {
    state.asks = true;
    mocks.ask.mockResolvedValueOnce({ mode: "give", partyMemberId: "pm1" }).mockResolvedValue({ mode: "roll" });
    const draft = await rolled({ tier: "2" });
    const count = draft.parts.filter((p) => p.ref !== undefined).length;
    expect(count).toBeGreaterThan(1);
    await draft.actions?.[0].run(draft.parts);
    expect(mocks.ask).toHaveBeenCalledTimes(count);
    expect(mocks.giveItem.mock.calls[0][1]).toEqual({ mode: "hero", memberId: "pm1" });
    expect(mocks.giveItem.mock.calls[1][1]).toEqual({ mode: "roll" });
  });

  // Bug caught: a coin drop of nothing when the coin row is emptied.
  it("drops no coins when the coin row is empty", async () => {
    const draft = await rolled({ tier: "2" });
    const parts = draft.parts.map((p) => (p.key === "coins" ? { ...p, value: "" } : p));
    await draft.actions?.[0].run(parts);
    expect(mocks.sendCurrencyDrop).not.toHaveBeenCalled();
    expect(mocks.giveItem).toHaveBeenCalled();
  });

  // Bug caught: a cancelled drop prompt carrying on to the next item, and the result not saying how far it got.
  it("stops at the first item the DM cancels, and says how many went", async () => {
    state.asks = true;
    const draft = await rolled({ tier: "4" });
    const count = draft.parts.filter((p) => p.ref !== undefined).length;
    expect(count).toBeGreaterThan(2);
    mocks.ask.mockResolvedValueOnce({ mode: "free" }).mockResolvedValueOnce(null);
    const result = await draft.actions?.[0].run(draft.parts);
    expect(mocks.giveItem).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining(`coins and 1 of ${count} items`) });
  });

  // Bug caught: a give that failed counted as given, and the rest still handed out.
  it("stops at a give that failed", async () => {
    mocks.giveItem.mockResolvedValueOnce(false);
    const draft = await rolled({ tier: "4" });
    const result = await draft.actions?.[0].run(draft.parts);
    expect(mocks.giveItem).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("0 of") });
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

  // Bug caught: the rows written to the wrong home, as the wrong kind, with the library half lost, or one request each.
  it("writes the currency row and an item row each in ONE insert, held at the place as prepared loot", async () => {
    const draft = await rolled({ tier: "2", location_id: PLACE });
    const items = draft.parts.filter((p) => p.ref !== undefined);
    const result = await draft.create?.(draft.parts);
    expect(result).toMatchObject({ record: { type: "location", id: PLACE }, route: null, heading: "Hoard put in The Sunken Vault", links: [{ label: "Open The Sunken Vault", route: `/locations?at=${PLACE}` }], parts: [{ label: "Hoard put in The Sunken Vault", ok: true }] });
    expect(mocks.createLoot).toHaveBeenCalledTimes(1);
    const rows = mocks.createLoot.mock.calls[0][0];
    expect(rows).toHaveLength(1 + items.length);
    expect(rows[0]).toMatchObject({ kind: "currency", location_id: PLACE, campaign_id: "c1", source_type: "prepared", beat_id: null, quest_id: null });
    expect(rows[0].payload.coins).toBeTypeOf("object");
    expect(rows[1]).toMatchObject({ kind: "item", library_item_id: items[0].ref, item_id: null, quantity: 1, location_id: PLACE });
  });

  // Bug caught: a typed-over item (no item behind it, which the table refuses) failing the write after the coins were saved.
  it("refuses an item the DM typed over, up front, writing nothing", async () => {
    const draft = await rolled({ tier: "1", location_id: PLACE });
    const parts = draft.parts.map((p) => (p.key === "item1" ? { ...p, value: "A cracked mirror" } : p));
    const result = await draft.create?.(parts);
    expect(mocks.createLoot).not.toHaveBeenCalled();
    expect(result).toMatchObject({ record: null, parts: [{ ok: false, error: expect.stringContaining("A cracked mirror is text you typed, not an item") }] });
  });

  // Bug caught: a save that throws reporting success, leaving the DM thinking the hoard is placed.
  it("reports a write that failed, without a record", async () => {
    mocks.createLoot.mockRejectedValue(new Error("denied"));
    const draft = await rolled({ tier: "1", location_id: PLACE });
    expect(await draft.create?.(draft.parts)).toMatchObject({ record: null, parts: [{ ok: false, error: expect.stringContaining("Nothing was put in The Sunken Vault") }] });
  });
});
