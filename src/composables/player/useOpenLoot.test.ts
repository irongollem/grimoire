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
    const { client } = run();
    await flushPromises();
    expect(client.getQueryCache().getAll()[0]?.state.status).toBe("error");
  });
});
