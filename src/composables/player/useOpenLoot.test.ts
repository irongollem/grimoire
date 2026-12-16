import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { useOpenLoot } from "./useOpenLoot";

const { fake, state, history } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return {
    fake: createSupabaseFake(),
    state: { campaignId: "c1" as string | null, memberId: "m1" as string | null },
    history: vi.fn<() => void>(),
  };
});

vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: state.campaignId }) }));
vi.mock("@/composables/player/usePlayerNavPrefs", async () => {
  const { computed } = await import("vue");
  return { useSeatMember: () => ({ memberId: computed(() => state.memberId) }) };
});
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ loadChatHistory: history, useCampaignMessages: history }));

const START = "2026-12-14T18:00:00Z";
const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  campaign_id: "c1",
  user_id: "dm",
  recipient_user_id: null,
  sender_name: "DM",
  type: "item_drop",
  created_at: "2026-12-14T19:00:00Z",
  metadata: null,
  ...over,
});

function run(since: string | null = START) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const sinceRef = ref(since);
  let result!: ReturnType<typeof useOpenLoot>;
  mount(
    { setup: () => ((result = useOpenLoot(() => sinceRef.value)), () => null) },
    { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } },
  );
  return { result, client, sinceRef };
}

beforeEach(() => {
  fake.reset();
  history.mockClear();
  state.campaignId = "c1";
  state.memberId = "m1";
});

describe("useOpenLoot", () => {
  // Bug: another campaign's loot, last week's drops or plain chat reaching the Hearth; the chat history loaded for a badge (#999).
  it("reads this campaign's loot since the session began, newest first, without the chat history", async () => {
    fake.seed("campaign_messages", [
      row("older", { created_at: "2026-12-14T18:30:00Z" }),
      row("coins", { type: "currency_drop" }),
      row("elsewhere", { campaign_id: "c2" }),
      row("lastWeek", { created_at: "2026-12-07T19:00:00Z" }),
      row("talk", { type: "chat" }),
    ]);
    const { result } = run();
    await flushPromises();
    expect(result.messages.value.map((m) => m.id)).toEqual(["coins", "older"]);
    expect(history).not.toHaveBeenCalled();
  });

  // Bug: fifty claimed drops pushing an older open one past the limit, so a player never sees it.
  it("asks only for what is still open", async () => {
    const at = (minute: number) => `2026-12-14T19:${String(minute).padStart(2, "0")}:00Z`;
    const claimed = Array.from({ length: 50 }, (_, i) =>
      row(`claimed${i}`, { created_at: at(i + 1), metadata: { claimed_by_user_id: "p2", quantity_remaining: 0 } }),
    );
    fake.seed("campaign_messages", [
      row("oldButOpen", { created_at: at(0), metadata: { claimed_by_user_id: null, quantity_remaining: 1 } }),
      ...claimed,
      row("emptied", { created_at: at(52), metadata: { claimed_by_user_id: null, quantity_remaining: 0 } }),
      row("taken", { type: "currency_drop", created_at: at(53), metadata: { claimed_by_user_id: "p2" } }),
      row("split", { type: "currency_drop", created_at: at(54), metadata: { claimed_by_user_id: "dm", split: { acks: [] } } }),
      row("pile", { type: "currency_drop", created_at: at(55), metadata: { claimed_by_user_id: null } }),
      row("sold", { type: "player_offer", created_at: at(56), metadata: { sold_to_user_id: "p2" } }),
      row("paid", { type: "vendor_offer", created_at: at(57), metadata: { paid_by_user_id: "p2" } }),
      row("forSale", { type: "vendor_offer", created_at: at(58), metadata: { paid_by_user_id: null } }),
    ]);
    const { result } = run();
    await flushPromises();
    expect(result.messages.value.map((m) => m.id)).toEqual(["forSale", "pile", "split", "oldButOpen"]);
  });

  // Bug: one campaign's or one evening's cached loot served for another.
  it("keys the cache by campaign and session start", async () => {
    const { client, sinceRef } = run();
    sinceRef.value = "2026-12-21T18:00:00Z";
    await flushPromises();
    expect(client.getQueryCache().getAll().map((q) => q.queryKey)).toEqual([
      ["open-loot", "c1", START],
      ["open-loot", "c1", "2026-12-21T18:00:00Z"],
    ]);
  });

  // Bug: a request sent between sessions or for an account with no character or campaign.
  it.each([
    ["between sessions", null, "c1", "m1"],
    ["with no character", START, "c1", null],
    ["with no campaign", START, null, "m1"],
  ])("asks nothing %s", async (_name, since, campaignId, memberId) => {
    state.campaignId = campaignId;
    state.memberId = memberId;
    fake.seed("campaign_messages", [row("a")]);
    const { result, client } = run(since);
    await flushPromises();
    expect(fake.calls).toEqual([]);
    expect(client.getQueryCache().getAll().map((q) => q.state.status)).toEqual(["pending"]);
    expect(result.messages.value).toEqual([]);
  });

  // Bug: a refused read passing for "nothing waiting" with no report (CLAUDE.md Client Reads).
  it("fails the query when the read fails", async () => {
    fake.failNext("campaign_messages", { message: "denied" });
    const { result } = run();
    await flushPromises();
    expect(result.failed.value).toBe(true);
  });
});
