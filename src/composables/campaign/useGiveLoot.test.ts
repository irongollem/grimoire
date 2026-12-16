import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sendItemDrop: vi.fn(),
  reportChatFailure: vi.fn(),
  invalidated: [] as unknown[],
}));

vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendItemDrop: mocks.sendItemDrop }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: mocks.reportChatFailure }) }));
vi.mock("@tanstack/vue-query", () => ({
  useQueryClient: () => ({ invalidateQueries: (f: { queryKey: unknown }) => { mocks.invalidated.push(f.queryKey); return Promise.resolve(); } }),
}));

import { useGiveLoot, type GiveItemDescriptor } from "./useGiveLoot";

const doc = (text: string) => JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

const sword: GiveItemDescriptor = {
  name: "Sword", itemRef: "i1", rarity: "rare", imageUrl: "true.png", description: doc("A true blade"),
  mundaneImageUrl: "plain.png", mundaneDescription: doc("A sword"), isContainer: false, quantity: 1,
};

beforeEach(() => {
  mocks.sendItemDrop.mockReset().mockResolvedValue(undefined);
  mocks.reportChatFailure.mockReset();
  mocks.invalidated.length = 0;
});

describe("useGiveLoot.giveItem", () => {
  // Fails if the identified art leaks: a rare vault item must be shown to the table only as its mundane self.
  it("a non-mundane vault item goes out with its mundane picture and words", async () => {
    await useGiveLoot().giveItem(sword, { mode: "free" }, 1);
    expect(mocks.sendItemDrop.mock.calls[0]?.[4]).toMatchObject({ imageUrl: "plain.png", description: "A sword" });
  });

  // Fails if the rule keys off rarity alone: a pack row the holder had identified shows its true face.
  it("an identified pack row keeps its true picture even when rare", async () => {
    await useGiveLoot().giveItem({ ...sword, isIdentified: true }, { mode: "free" }, 1);
    expect(mocks.sendItemDrop.mock.calls[0]?.[4]).toMatchObject({ imageUrl: "true.png", description: "A true blade", isIdentified: true });
  });

  // Fails if the hero id is not forwarded as giveTo: the give would not reach their pack.
  it("a hero give passes the member and the mode", async () => {
    await useGiveLoot().giveItem(sword, { mode: "hero", memberId: "pm1" }, 3);
    expect(mocks.sendItemDrop).toHaveBeenCalledWith("Sword", "i1", 3, "rare", expect.objectContaining({ mode: "hero", giveTo: "pm1" }));
  });

  // Fails if the source is dropped or the packs are not refreshed: the row would stay on screen after it was consumed.
  it("a give from a pack row sends the source and refreshes every pack query", async () => {
    await useGiveLoot().giveItem({ ...sword, source: { kind: "party", id: "r1" } }, { mode: "stash" }, 1);
    expect(mocks.sendItemDrop.mock.calls[0]?.[4]).toMatchObject({ source: { kind: "party", id: "r1" } });
    expect(mocks.invalidated).toEqual([["party-inventory"], ["npc-inventory"], ["items"]]);
  });

  // Fails if the catch is gone: a refused give would escape unreported, or refresh packs that did not change.
  it("a refused give is reported, resolves false and refreshes nothing", async () => {
    mocks.sendItemDrop.mockRejectedValue(new Error("Not authorized"));
    const ok = await useGiveLoot().giveItem({ ...sword, source: { kind: "npc", id: "r1" } }, { mode: "free" }, 1);
    expect(ok).toBe(false);
    expect(mocks.reportChatFailure).toHaveBeenCalledOnce();
    expect(mocks.invalidated).toEqual([]);
  });
});
