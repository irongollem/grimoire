import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, reactive } from "vue";
import { useHearthWaiting } from "./useHearthWaiting";

const state = vi.hoisted(() => ({
  memberId: "m1" as string | null,
  campaignId: "c1" as string | null,
  member: null as Record<string, unknown> | null,
  unread: [] as unknown[],
  messages: [] as unknown[],
  loadChatHistory: vi.fn<() => void>(),
}));

vi.mock("@/composables/player/usePlayerNavPrefs", async () => {
  const { computed } = await import("vue");
  return { useSeatMember: () => ({ memberId: computed(() => state.memberId), member: computed(() => state.member) }) };
});
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: state.campaignId }) }));
vi.mock("@/composables/player/usePlayerUnread", async () => {
  const { computed } = await import("vue");
  return { usePlayerUnread: () => ({ items: computed(() => state.unread) }) };
});
vi.mock("@/composables/campaign/useCampaignMessages", async () => {
  const { computed, ref } = await import("vue");
  return {
    loadChatHistory: state.loadChatHistory,
    useCampaignMessages: () => ({ messages: computed(() => state.messages), myUserId: ref("me") }),
  };
});
vi.mock("@/composables/currency/useCurrency", async () => {
  const { ref } = await import("vue");
  return { useCurrency: () => ({ currency: ref({ denominations: [] }) }) };
});

const START = "2026-12-14T18:00:00Z";
const handout = { kind: "handout", id: "h1", title: "The torn map", to: { name: "play-handout" } };
const note = { kind: "note", id: "n1", title: "A note", to: { name: "play-journal" } };
const drop = {
  id: "msg1",
  type: "item_drop",
  user_id: "dm",
  recipient_user_id: null,
  created_at: "2026-12-14T19:00:00Z",
  metadata: { item_name: "Rope", quantity: 1, claimed_by_user_id: null, item_rarity: null },
};
const alive = { id: "m1", current_hp: 9, death_save_successes: 0, death_save_failures: 0, rest_called: "short" };

beforeEach(() => {
  state.memberId = "m1";
  state.campaignId = "c1";
  state.member = null;
  state.unread = [handout, note];
  state.messages = [drop];
  state.loadChatHistory.mockClear();
});

describe("useHearthWaiting", () => {
  // Bug caught: the badge counting every unread thing, or missing the loot on the table.
  it("counts handouts and open loot of the running session, no other unread thing", () => {
    const { rows, count } = useHearthWaiting(() => START);
    expect(rows.value.map((r) => r.key)).toEqual(["handout-h1", "msg-msg1"]);
    expect(count.value).toBe(2);
  });

  // Bug caught: loot from an earlier evening listed between sessions, and the deferred chat history fetched for nothing (#999).
  it("leaves loot and the chat history alone between sessions", () => {
    const { count } = useHearthWaiting(() => null);
    expect(count.value).toBe(1);
    expect(state.loadChatHistory).not.toHaveBeenCalled();
  });

  // Bug caught: the no-argument call the badge makes reading loot, or fetching the history for it.
  it("leaves loot out when no session start is given", () => {
    const { count } = useHearthWaiting();
    expect(count.value).toBe(1);
    expect(state.loadChatHistory).not.toHaveBeenCalled();
  });

  // Bug caught: no history asked for when a session starts while the page is open, so the drops never appear.
  it("asks for the chat history when a session starts", async () => {
    const live = reactive({ startedAt: null as string | null });
    useHearthWaiting(() => live.startedAt);
    live.startedAt = START;
    await nextTick();
    expect(state.loadChatHistory).toHaveBeenCalledOnce();
  });

  // Bug caught: an account with no character, or no campaign, being counted or sending the history read.
  it.each([
    ["no character", null, "c1"],
    ["no campaign", "m1", null],
  ])("is empty with %s", (_name, memberId, campaignId) => {
    state.memberId = memberId;
    state.campaignId = campaignId;
    state.member = alive;
    const { count } = useHearthWaiting(() => START);
    expect(count.value).toBe(0);
    expect(state.loadChatHistory).not.toHaveBeenCalled();
  });

  // Bug caught: a called rest missing from the badge, or listed as a plain row beside its card.
  it("counts a called rest outside the rows", () => {
    state.member = alive;
    const { rows, rest, count } = useHearthWaiting(() => null);
    expect(rest.value).toBe("short");
    expect(rows.value).toHaveLength(1);
    expect(count.value).toBe(2);
  });

  // Bug caught: a dead hero offered a rest (a dead character takes none, rules/heroHp).
  it("counts no rest for a dead hero", () => {
    state.member = { ...alive, current_hp: 0, death_save_failures: 3 };
    const { rest, count } = useHearthWaiting(() => null);
    expect(rest.value).toBeNull();
    expect(count.value).toBe(1);
  });
});
