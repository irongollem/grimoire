import { beforeEach, describe, expect, it, vi } from "vitest";
import { useHearthWaiting } from "./useHearthWaiting";

const state = vi.hoisted(() => ({
  memberId: "m1" as string | null,
  campaignId: "c1" as string | null,
  member: null as Record<string, unknown> | null,
  unread: [] as unknown[],
  messages: [] as unknown[],
  startedAt: null as string | null,
  since: (() => null) as () => string | null,
}));

vi.mock("@/composables/player/usePlayerNavPrefs", async () => {
  const { computed } = await import("vue");
  return { useSeatMember: () => ({ memberId: computed(() => state.memberId), member: computed(() => state.member) }) };
});
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: state.campaignId }) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ user: { id: "me" } }) }));
vi.mock("@/composables/player/usePlayerUnread", async () => {
  const { computed } = await import("vue");
  return { usePlayerUnread: () => ({ items: computed(() => state.unread) }) };
});
vi.mock("@/composables/campaign/useCampaignSession", async () => {
  const { computed } = await import("vue");
  return { usePlayerSessionState: () => ({ data: computed(() => ({ startedAt: state.startedAt })) }) };
});
vi.mock("@/composables/player/useOpenLoot", async () => {
  const { computed } = await import("vue");
  return {
    useOpenLoot: (since: () => string | null) => {
      state.since = since;
      return { messages: computed(() => state.messages) };
    },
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
  state.startedAt = START;
});

describe("useHearthWaiting", () => {
  // Bug caught: the badge not matching the cards, counting other unread things, or a card with no drop to claim from.
  it("counts one per card: handouts and open loot of the running session", () => {
    const { rows, count } = useHearthWaiting();
    expect(rows.value.map((r) => [r.key, r.drop?.messageId ?? null])).toEqual([["handout-h1", null], ["msg-msg1", "msg1"]]);
    expect(count.value).toBe(rows.value.length);
  });

  // Bug caught: loot read from the wrong moment, so earlier evenings show (or nothing does).
  it("reads loot from the running session's start", () => {
    useHearthWaiting();
    expect(state.since()).toBe(START);
  });

  // Bug caught: loot from an earlier evening listed between sessions.
  it("counts no loot between sessions", () => {
    state.startedAt = null;
    const { count } = useHearthWaiting();
    expect(count.value).toBe(1);
  });

  // Bug caught: an account with no character, or no campaign, being counted.
  it.each([
    ["no character", null, "c1"],
    ["no campaign", "m1", null],
  ])("is empty with %s", (_name, memberId, campaignId) => {
    state.memberId = memberId;
    state.campaignId = campaignId;
    state.member = alive;
    const { count } = useHearthWaiting();
    expect(count.value).toBe(0);
  });

  // Fails if a split is headed like loot still to be claimed: the coins are already in the purse.
  it("heads a coin split as coins from the DM", () => {
    state.messages = [
      { ...drop, id: "s1", type: "currency_drop", metadata: { label: null, coins: { gp: 40 }, claimed_by_user_id: "dm", split: { share: { gp: 20 }, remainder: {}, members: [{ party_member_id: "m1", name: "Bram" }], acks: [] } } },
    ];
    expect(useHearthWaiting().rows.value.find((r) => r.messageId === "s1")?.eyebrow).toBe("Coins from the DM");
  });

  // Bug caught: a called rest missing from the badge, or listed as a plain row beside its card.
  it("counts a called rest outside the rows", () => {
    state.member = alive;
    state.startedAt = null;
    const { rows, rest, count } = useHearthWaiting();
    expect(rest.value).toBe("short");
    expect(rows.value).toHaveLength(1);
    expect(count.value).toBe(2);
  });

  // Bug caught: a dead hero offered a rest (a dead character takes none, rules/heroHp).
  it("counts no rest for a dead hero", () => {
    state.member = { ...alive, current_hp: 0, death_save_failures: 3 };
    state.startedAt = null;
    const { rest, count } = useHearthWaiting();
    expect(rest.value).toBeNull();
    expect(count.value).toBe(1);
  });
});
