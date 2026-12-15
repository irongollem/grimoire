import { describe, expect, it, beforeEach, vi } from "vitest";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});

const mocks = vi.hoisted(() => ({
  campaignStore: { activeCampaignId: null as string | null },
  selects: [] as string[],
  limits: [] as number[],
  /** When set, the next windowed read starts now but answers only when this resolves. */
  hold: null as Promise<void> | null,
  sent: 0,
  testRun: false,
  ui: { playingAs: false, dmTalkAsNpcId: "", dmTalkAsNpcName: null as string | null, dmTalkAsNpcFace: null as { portrait: string | null; focal: { x: number; y: number } | null } | null },
}));

type Chain = { [key: string]: unknown };

/**
 * The fake, with the two request-shape facts #999 pins (which columns, which
 * window size) recorded, and the ability to hold one windowed read back so a
 * refresh can be in flight while something else happens.
 */
function wrap(builder: object): Chain {
  return new Proxy(builder as Chain, {
    get(target, prop) {
      const value = target[prop as string];
      if (typeof value !== "function") return value;
      return (...args: unknown[]) => {
        if (prop === "select") mocks.selects.push(String(args[0]));
        // The database stamps these; the fake does not.
        if (prop === "insert") args[0] = { id: `sent-${++mocks.sent}`, created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, 10 + mocks.sent)).toISOString(), ...(args[0] as object) };
        const result = (value as (...a: unknown[]) => unknown).apply(target, args);
        if (prop === "limit") {
          mocks.limits.push(Number(args[0]));
          const held = mocks.hold;
          mocks.hold = null;
          if (held) {
            const snapshot = Promise.resolve(wrap(target));
            return held.then(() => snapshot);
          }
        }
        return result === target ? wrap(target) : result;
      };
    },
  });
}

vi.mock("@/composables/encounters/useTestRun", () => ({ useTestRun: () => ({ active: () => mocks.testRun }) }));
vi.mock("@/lib/supabase", () => ({
  supabase: { from: (table: string) => wrap(fake.client.from(table) as object), rpc: vi.fn() },
}));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => mocks.campaignStore }));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ user: { id: "u1" }, isDM: false, profile: null }),
}));
vi.mock("@/stores/ui/app", () => ({
  useAppUiStore: () => mocks.ui,
}));
vi.mock("@/aiTable/public/table", () => ({
  useTableUiStore: () => mocks.ui,
}));
vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: { value: [] } }) }));
vi.mock("@/composables/party/useSpeaker", () => ({
  useSpeaker: () => ({
    speaker: (c: { name: string }) => ({ name: c.name, forPartyMemberId: null }),
    forPartyMemberIdOfName: () => null,
  }),
}));
vi.mock("@/composables/campaign/useCampaignMembers", () => ({
  useCampaignMembers: () => ({ data: { value: [] } }),
}));

import { useCampaignMessages } from "./useCampaignMessages";
import { supabase } from "@/lib/supabase";

const msg = (id: string, created_at: string, over: Record<string, unknown> = {}) => ({
  id, campaign_id: "c-ring", user_id: "u2", recipient_user_id: null, type: "chat",
  sender_name: "x", message: id, metadata: null, created_at, ...over,
});
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

beforeEach(() => {
  fake.reset();
  mocks.hold = null;
  mocks.sent = 0;
  mocks.selects.length = 0;
  mocks.limits.length = 0;
});

describe("useCampaignMessages write errors", () => {
  beforeEach(() => {
    mocks.campaignStore.activeCampaignId = "c1";
  });

  it("sendMessage throws a refused insert instead of vanishing", async () => {
    const { sendMessage, messages } = useCampaignMessages();
    await flush();
    fake.failNext("campaign_messages", { message: "new row violates row-level security policy", code: "42501" });
    await expect(sendMessage("psst", "u2")).rejects.toMatchObject({ code: "42501" });
    expect(messages.value).toHaveLength(0);
    expect(fake.rows("campaign_messages")).toEqual([]);
  });

  it("deleteMessage throws a refused delete", async () => {
    const { deleteMessage } = useCampaignMessages();
    await flush();
    fake.failNext("campaign_messages", { message: "denied" });
    await expect(deleteMessage("m1")).rejects.toMatchObject({ message: "denied" });
  });

  it("sendMessage files the trimmed line under this campaign and the sender, and sends nothing for blank text", async () => {
    const { sendMessage } = useCampaignMessages();
    await sendMessage("   ");
    expect(fake.rows("campaign_messages")).toEqual([]);
    await sendMessage("  hello  ", "u2");
    expect(fake.rows("campaign_messages")).toMatchObject([
      { campaign_id: "c1", user_id: "u1", recipient_user_id: "u2", message: "hello", type: "chat" },
    ]);
  });
});

describe("a line the DM says as an NPC (#1270)", () => {
  beforeEach(() => {
    mocks.campaignStore.activeCampaignId = "c1";
    Object.assign(mocks.ui, { dmTalkAsNpcId: "", dmTalkAsNpcName: null, dmTalkAsNpcFace: null });
  });

  // Bug caught: a talk-as-NPC line stored as plain text, so players see a bare bubble with no face.
  it("names the NPC and carries their face, beside any mentions", async () => {
    Object.assign(mocks.ui, { dmTalkAsNpcId: "n1", dmTalkAsNpcName: "Old Tam", dmTalkAsNpcFace: { portrait: "http://localhost:54321/storage/tam.webp", focal: { x: 40, y: 10 } } });
    const { sendMessage } = useCampaignMessages();
    await sendMessage("Move along.");
    await sendMessage("Move along, @Mira.", null, [{ kind: "dm" } as never]);
    expect(fake.rows("campaign_messages")).toMatchObject([
      { sender_name: "Old Tam", metadata: { for_npc_id: "n1", speaker_portrait_url: "http://localhost:54321/storage/tam.webp", speaker_portrait_focal: { x: 40, y: 10 } } },
      { metadata: { for_npc_id: "n1", mentions: [{ kind: "dm" }] } },
    ]);
  });

  // Bug caught: the NPC's id stuck on the DM's own lines after they switch back to speaking as themselves.
  it("carries no NPC once the DM speaks as themselves", async () => {
    const { sendMessage } = useCampaignMessages();
    await sendMessage("Right, roll initiative.");
    expect(fake.rows("campaign_messages")[0]).toMatchObject({ metadata: null });
  });
});

describe("sendRoll keeps a whisper until the crit is certain", () => {
  const roll = { total: 22, label: "Attack", modifier: 3, breakdown: [{ val: 19, dropped: false }], isCrit: true, isFumble: false };

  beforeEach(() => {
    mocks.campaignStore.activeCampaignId = "c1";
    fake.reset();
  });

  it.each([
    ["a 19 that has to hit stays whispered", { critNeedsHit: true as const }, "u2"],
    ["a natural 20 is public", {}, null],
  ])("%s", async (_name, extra, recipient) => {
    const { sendRoll } = useCampaignMessages();
    await sendRoll({ ...roll, ...extra }, "u2", "Tamsin");
    const insert = fake.calls.find((c) => c.target === "campaign_messages" && c.op === "insert");
    expect(insert?.payload).toMatchObject({ recipient_user_id: recipient });
  });
});

describe("coin messages carry whole, non-negative coins", () => {
  beforeEach(() => {
    mocks.campaignStore.activeCampaignId = "c1";
  });

  // Fails if the clamp is removed: a negative or fractional drop would
  // subtract from, or corrupt, the claimer's purse.
  it("sendCurrencyDrop floors fractions, drops negatives and zeros, and posts nothing for an empty purse", async () => {
    const { sendCurrencyDrop } = useCampaignMessages();
    await sendCurrencyDrop({ gp: 5.9, sp: -3, cp: 0 });
    expect(fake.rows("campaign_messages")).toMatchObject([
      { type: "currency_drop", message: "dropped currency: 5 gp", metadata: { coins: { gp: 5 } } },
    ]);
    await sendCurrencyDrop({ gp: -1, sp: 0 });
    expect(fake.rows("campaign_messages")).toHaveLength(1);
  });

  it("sendVendorOffer and sendPlayerOffer store the price as cleaned coins", async () => {
    const { sendVendorOffer, sendPlayerOffer } = useCampaignMessages();
    await sendVendorOffer("Rope", "Rope", null, { gp: 1.5, sp: 2 });
    await sendPlayerOffer("Sword", null, "inv1", 1, "pm1", { gp: -4, cp: 7 });
    expect(fake.rows("campaign_messages")).toMatchObject([
      { type: "vendor_offer", metadata: { price: { gp: 1, sp: 2 } } },
      { type: "player_offer", metadata: { price: { cp: 7 }, quantity: 1 } },
    ]);
  });
});

describe("offers keep the whole item reference (#1359)", () => {
  beforeEach(() => {
    mocks.campaignStore.activeCampaignId = "c1";
  });

  // Bug caught: a library item sold or offered through chat keeping only `item_id`, so its library half and its base were
  // lost and the buyer's row was a Flame Tongue with no base (or free text).
  it("vendor and player offers write the entry, the library item and the base", async () => {
    const { sendVendorOffer, sendPlayerOffer } = useCampaignMessages();
    await sendVendorOffer("A sword", "Flame Tongue", "srd_flame_tongue@srd_longsword", { gp: 1 });
    await sendPlayerOffer("Flame Tongue", "srd_flame_tongue@srd_greatsword", "inv1", 1, "pm1", { gp: 1 });
    expect(fake.rows("campaign_messages")).toMatchObject([
      { type: "vendor_offer", metadata: { item_id: null, library_item_id: "srd_flame_tongue", base_library_item_id: "srd_longsword" } },
      { type: "player_offer", metadata: { item_id: null, library_item_id: "srd_flame_tongue", base_library_item_id: "srd_greatsword" } },
    ]);
  });
});

describe("useCampaignMessages history (#999)", () => {
  it("reads only a narrow probe while the chat has never been opened, then the full window once", async () => {
    mocks.campaignStore.activeCampaignId = "c-probe";
    // The watcher is module-level and starts once; take a fresh module for it.
    vi.resetModules();
    const { useCampaignMessages, loadChatHistory } = await import("./useCampaignMessages");
    useCampaignMessages();
    await flush();
    expect(mocks.selects).toHaveLength(1);
    expect(mocks.selects[0]).not.toBe("*");
    expect(mocks.limits).toEqual([20]);

    loadChatHistory();
    loadChatHistory();
    await flush();
    expect(mocks.selects.filter((c) => c === "*")).toHaveLength(1);
    expect(mocks.limits).toEqual([20, 100]);
  });

  it("loads this campaign's lines only, never another campaign's", async () => {
    mocks.campaignStore.activeCampaignId = "c-ring";
    fake.seed("campaign_messages", [msg("here", "2026-01-01T00:00:01Z"), msg("elsewhere", "2026-01-01T00:00:02Z", { campaign_id: "other" })]);
    vi.resetModules();
    const { useCampaignMessages, loadChatHistory } = await import("./useCampaignMessages");
    const { messages } = useCampaignMessages();
    loadChatHistory();
    await flush();
    expect(messages.value.map((m) => m.id)).toEqual(["here"]);
  });

  it("opens a line named by id only if it belongs to this campaign", async () => {
    mocks.campaignStore.activeCampaignId = "c-ring";
    fake.seed("campaign_messages", [msg("mine", "2026-01-01T00:00:01Z"), msg("foreign", "2026-01-01T00:00:02Z", { campaign_id: "other" })]);
    vi.resetModules();
    const { useCampaignMessages } = await import("./useCampaignMessages");
    const { messages, ensureMessage } = useCampaignMessages();
    await ensureMessage("foreign");
    await ensureMessage("mine");
    expect(messages.value.map((m) => m.id)).toEqual(["mine"]);
  });
});

describe("useCampaignMessages rings (#999 4.2)", () => {
  it("a foreign ring re-reads the window and drops a row another client deleted", async () => {
    mocks.campaignStore.activeCampaignId = "c-ring";
    fake.seed("campaign_messages", [msg("a", "2026-01-01T00:00:01Z"), msg("b", "2026-01-01T00:00:02Z")]);
    vi.resetModules();
    const rings = await import("@/lib/campaignLiveSync/rings");
    const { useCampaignMessages, loadChatHistory } = await import("./useCampaignMessages");
    const { messages } = useCampaignMessages();
    loadChatHistory();
    await flush();
    expect(messages.value.map((m) => m.id)).toEqual(["a", "b"]);

    fake.reset();
    fake.seed("campaign_messages", [msg("a", "2026-01-01T00:00:01Z")]);
    rings.emitCampaignRing("c-ring", { table: "campaign_messages" });
    await flush();
    expect(messages.value.map((m) => m.id)).toEqual(["a"]);
  });

  it("shows a player only the lines meant for them: public ones, whispers to or from them, never someone else's whisper or a DM-only roll", async () => {
    mocks.campaignStore.activeCampaignId = "c-ring";
    fake.seed("campaign_messages", [
      msg("public", "2026-01-01T00:00:01Z"),
      msg("to-me", "2026-01-01T00:00:02Z", { recipient_user_id: "u1" }),
      msg("from-me", "2026-01-01T00:00:03Z", { user_id: "u1", recipient_user_id: "u2" }),
      msg("between-others", "2026-01-01T00:00:04Z", { user_id: "u2", recipient_user_id: "u3" }),
      msg("dm-roll", "2026-01-01T00:00:05Z", { type: "dm_roll", user_id: "u1", recipient_user_id: "dm" }),
    ]);
    vi.resetModules();
    const { useCampaignMessages, loadChatHistory } = await import("./useCampaignMessages");
    const { messages } = useCampaignMessages();
    loadChatHistory();
    await flush();
    expect(messages.value.map((m) => m.id)).toEqual(["public", "to-me", "from-me"]);
  });

  it("ignores other campaigns' rings, but reconcile re-reads", async () => {
    mocks.campaignStore.activeCampaignId = "c-ring";
    fake.seed("campaign_messages", [msg("a", "2026-01-01T00:00:01Z")]);
    vi.resetModules();
    const rings = await import("@/lib/campaignLiveSync/rings");
    const { useCampaignMessages, loadChatHistory } = await import("./useCampaignMessages");
    useCampaignMessages();
    loadChatHistory();
    await flush();
    mocks.limits.length = 0;
    rings.emitCampaignRing("other", { table: "campaign_messages" });
    await flush();
    expect(mocks.limits).toEqual([]);
    rings.emitCampaignReconcile("c-ring");
    await flush();
    expect(mocks.limits).toEqual([100]);
  });

  it("a refresh that began before my send cannot drop my message", async () => {
    mocks.campaignStore.activeCampaignId = "c-ring";
    fake.seed("campaign_messages", [msg("a", "2026-01-01T00:00:01Z")]);
    vi.resetModules();
    const rings = await import("@/lib/campaignLiveSync/rings");
    const { useCampaignMessages, loadChatHistory } = await import("./useCampaignMessages");
    const { messages, sendMessage } = useCampaignMessages();
    loadChatHistory();
    await flush();

    // A refresh starts and answers late; its snapshot predates my send.
    let release: () => void = () => {};
    mocks.hold = new Promise<void>((resolve) => { release = resolve; });
    rings.emitCampaignRing("c-ring", { table: "campaign_messages" });
    await flush();

    await sendMessage("hello");
    expect(messages.value.map((m) => m.message)).toEqual(["a", "hello"]);

    release();
    await flush();
    expect(messages.value.map((m) => m.message)).toEqual(["a", "hello"]);
  });

  it("a refresh that began before a delete cannot bring the deleted line back", async () => {
    mocks.campaignStore.activeCampaignId = "c-ring";
    fake.seed("campaign_messages", [msg("a", "2026-01-01T00:00:01Z"), msg("b", "2026-01-01T00:00:02Z")]);
    vi.resetModules();
    const rings = await import("@/lib/campaignLiveSync/rings");
    const { useCampaignMessages, loadChatHistory } = await import("./useCampaignMessages");
    const { messages, deleteMessage } = useCampaignMessages();
    loadChatHistory();
    await flush();

    let release: () => void = () => {};
    mocks.hold = new Promise<void>((resolve) => { release = resolve; });
    rings.emitCampaignRing("c-ring", { table: "campaign_messages" });
    await flush();

    await deleteMessage("b");
    expect(messages.value.map((m) => m.id)).toEqual(["a"]);
    expect(fake.rows("campaign_messages").map((m) => m.id)).toEqual(["a"]);
    release();
    await flush();
    expect(messages.value.map((m) => m.id)).toEqual(["a"]);
  });
});

describe("sendItemDrop hands the DM's Need or Greed choice to the server", () => {
  beforeEach(() => {
    mocks.campaignStore.activeCampaignId = "c1";
    vi.mocked(supabase.rpc).mockReset();
  });


  const posted = { id: "m9", campaign_id: "c1", user_id: "u1", recipient_user_id: null, type: "item_drop", sender_name: "DM", message: "dropped Rope", metadata: null, created_at: "2026-01-01T00:00:00Z" };

  // Fails if a pack source is dropped from the call: the row would stay in the pack and the item be duplicated.
  it("a give from a pack row names the source so the server consumes it", async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({ data: posted, error: null } as never);
    const { sendItemDrop } = useCampaignMessages();
    await sendItemDrop("Rope", null, 1, null, { mode: "stash", source: { kind: "npc", id: "row1" } });
    expect(supabase.rpc).toHaveBeenCalledWith("give_item", expect.objectContaining({ p_mode: "stash", p_party_member_id: null, p_source_kind: "npc", p_source_id: "row1" }));
  });

  // Fails if the hero guard is gone: the server would be asked to give to nobody.
  it("a hero give without a hero is refused before any call", async () => {
    const { sendItemDrop } = useCampaignMessages();
    await expect(sendItemDrop("Rope", null, 1, null, { mode: "hero" })).rejects.toThrow();
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it("a refused give throws instead of vanishing", async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({ data: null, error: { message: "Not authorized" } } as never);
    const { sendItemDrop } = useCampaignMessages();
    await expect(sendItemDrop("Rope", null, 1, null, { mode: "free" })).rejects.toMatchObject({ message: "Not authorized" });
  });

  // Fails if the empty row a quiet give answers with is pushed as a chat line.
  it("a quiet give adds no line to the chat", async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({ data: { id: null, type: null, created_at: null }, error: null } as never);
    const { sendItemDrop, messages } = useCampaignMessages();
    const before = messages.value.length;
    await sendItemDrop("Rope", null, 1, null, { mode: "stash" });
    expect(messages.value).toHaveLength(before);
  });

  // Fails if a give with nowhere to go returns quietly: the menu would say "Given" and a loot list would drop the item.
  it("a give with no campaign, or in a test run, throws", async () => {
    const { sendItemDrop, splitCoins, giveCoinsTo, sendCurrencyDrop } = useCampaignMessages();
    const gives = () => [
      sendItemDrop("Rope", null, 1, null, { mode: "free" }),
      splitCoins({ gp: 5 }),
      giveCoinsTo("pm1", { gp: 5 }),
      sendCurrencyDrop({ gp: 5 }),
    ];
    mocks.campaignStore.activeCampaignId = null as never;
    for (const give of gives()) await expect(give).rejects.toThrow("Open a campaign first.");
    mocks.campaignStore.activeCampaignId = "c1";
    mocks.testRun = true;
    for (const give of gives()) await expect(give).rejects.toThrow("test run");
    mocks.testRun = false;
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  // Fails if a test fight's thrown weapon errors (the weapon could then not be thrown) or reaches the table's chat.
  it("a thrown weapon in a test run posts nothing and does not fail", async () => {
    mocks.testRun = true;
    const { sendItemDrop } = useCampaignMessages();
    await sendItemDrop("Dagger", null, 1, null, { thrown: true });
    mocks.testRun = false;
    expect(fake.rows("campaign_messages").filter((m) => m.type === "item_drop")).toEqual([]);
  });
});

describe("coin gives", () => {
  beforeEach(() => {
    mocks.campaignStore.activeCampaignId = "c1";
    vi.mocked(supabase.rpc).mockReset();
  });
  const posted = { id: "m10", campaign_id: "c1", user_id: "u1", recipient_user_id: null, type: "currency_drop", sender_name: "DM", message: "x", metadata: null, created_at: "2026-01-01T00:00:00Z" };

  // Fails if fractional or negative coins reach the server: purses would be corrupted.
  it("a split sends whole non-negative coins and posts the returned row", async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({ data: posted, error: null } as never);
    const { splitCoins, messages } = useCampaignMessages();
    await splitCoins({ gp: 12.7, sp: -3 });
    expect(supabase.rpc).toHaveBeenCalledWith("split_coins", expect.objectContaining({ p_coins: { gp: 12 } }));
    expect(messages.value.map((m) => m.id)).toContain("m10");
  });

  // Fails if an empty pile is sent: the server would raise on a zero give.
  it("an empty split or give sends nothing", async () => {
    const { splitCoins, giveCoinsTo } = useCampaignMessages();
    await splitCoins({ gp: 0 });
    await giveCoinsTo("pm1", {});
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it("a give to one hero names the hero; a refusal throws", async () => {
    vi.mocked(supabase.rpc).mockResolvedValueOnce({ data: posted, error: null } as never);
    const { giveCoinsTo } = useCampaignMessages();
    await giveCoinsTo("pm1", { gp: 5 }, "Reward");
    expect(supabase.rpc).toHaveBeenCalledWith("give_coins_drop", expect.objectContaining({ p_party_member_id: "pm1", p_label: "Reward" }));
    vi.mocked(supabase.rpc).mockResolvedValueOnce({ data: null, error: { message: "Not authorized" } } as never);
    await expect(giveCoinsTo("pm1", { gp: 5 })).rejects.toMatchObject({ message: "Not authorized" });
  });

});
