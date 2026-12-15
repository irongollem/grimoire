import { beforeEach, describe, expect, it, vi } from "vitest";
import { useLootClaims } from "./useLootClaims";
import type { CampaignMessage } from "@/types/chat.types";

const { fake, claims, invalidate, failure } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return {
    fake: createSupabaseFake(),
    claims: {
      claimItemDrop: vi.fn<() => Promise<unknown>>(),
      grabItemDrop: vi.fn<() => Promise<unknown>>(),
      chooseLootRoll: vi.fn<() => Promise<unknown>>(),
      resolveLootRoll: vi.fn<() => Promise<unknown>>(),
      claimCurrencyDrop: vi.fn<() => Promise<unknown>>(),
    },
    invalidate: vi.fn<(filter: { queryKey: string[] }) => Promise<void>>(async () => {}),
    failure: vi.fn<() => void>(),
  };
});

vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));
vi.mock("@tanstack/vue-query", () => ({ useQueryClient: () => ({ invalidateQueries: invalidate }) }));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => claims }));
vi.mock("@/composables/campaign/chatSendErrors", async (original) => ({
  ...(await original<object>()),
  useChatSendFailure: () => ({ reportChatFailure: failure }),
}));
vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: { value: [] } }) }));
vi.mock("@/composables/party/useSpeaker", () => ({ useSpeaker: () => ({ speakerName: () => "" }) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ linkedPartyMemberId: "m1", publicName: "Ann" }) }));
vi.mock("@/stores/ui/app", () => ({ useAppUiStore: () => ({ dmTalkAsNpcName: null }) }));

const item = { id: "i", type: "item_drop", metadata: { claimed_by_user_id: null } } as unknown as CampaignMessage;
const coins = { id: "g", type: "currency_drop", metadata: { claimed_by_user_id: null } } as unknown as CampaignMessage;
const invalidated = () => invalidate.mock.calls.map(([f]) => f.queryKey[0]);

beforeEach(() => {
  fake.reset();
  invalidate.mockClear();
  failure.mockClear();
  for (const fn of Object.values(claims)) fn.mockReset().mockResolvedValue({});
});

describe("useLootClaims", () => {
  // Bug: a claimed drop staying on the Hearth and in the badge until something else rings.
  it.each([
    ["Take", () => useLootClaims().claimItem(item, false), "party-inventory"],
    ["Grab", () => useLootClaims().grabItem(item, 2, false), "party-inventory"],
    ["coins", () => useLootClaims().claimCurrency(coins), "party"],
    ["a roll choice", () => useLootClaims().chooseRoll("i", "need"), "open-loot"],
  ])("refreshes the open loot after %s", async (_name, act, also) => {
    await act();
    expect(invalidated()).toEqual(expect.arrayContaining(["open-loot", also]));
  });

  // Bug: a lost race toasted as a failure, refreshing packs as if something was delivered, or leaving the gone drop up.
  it.each([
    ["a claim", "claimItemDrop", "Already claimed", () => useLootClaims().claimItem(item, false)],
    ["a grab", "grabItemDrop", "stack exhausted", () => useLootClaims().grabItem(item, 1, false)],
    ["coins", "claimCurrencyDrop", "Already claimed", () => useLootClaims().claimCurrency(coins)],
  ] as const)("only re-reads the table when someone else was first: %s", async (_name, fn, said, act) => {
    claims[fn].mockRejectedValue({ message: said });
    await act();
    expect(invalidated()).toEqual(["open-loot"]);
    expect(failure).not.toHaveBeenCalled();
  });

  // Bug: a refused or failed claim swallowed, so the button seems to do nothing.
  it.each([
    ["a claim", "claimItemDrop", () => useLootClaims().claimItem(item, false)],
    ["a grab", "grabItemDrop", () => useLootClaims().grabItem(item, 1, false)],
    ["coins", "claimCurrencyDrop", () => useLootClaims().claimCurrency(coins)],
  ] as const)("reports any other failure of %s", async (_name, fn, act) => {
    claims[fn].mockRejectedValue({ message: "Not a campaign member" });
    await act();
    expect(failure).toHaveBeenCalledOnce();
    expect(invalidated()).toEqual([]);
  });

  // Bug: a closed roll swallowed silently, so the press seems to have counted.
  it("reports a roll the server refused", async () => {
    claims.chooseLootRoll.mockRejectedValue(new Error("closed"));
    await useLootClaims().chooseRoll("i", "need");
    expect(failure).toHaveBeenCalledOnce();
  });

  // Bug: "Got it" leaving the split card up.
  it("acknowledges a split and refreshes the open loot", async () => {
    const acked = vi.fn<(args: Record<string, unknown>) => null>(() => null);
    fake.onRpc("ack_coin_split", acked);
    await useLootClaims().ackSplit("s1");
    expect(acked).toHaveBeenCalledWith({ p_message_id: "s1" });
    expect(invalidated()).toEqual(["open-loot"]);
  });

  // Bug: a refused "Got it" reported as done.
  it("throws when the acknowledgement is refused", async () => {
    fake.onRpc("ack_coin_split", () => null);
    fake.failNext("ack_coin_split", { message: "not yours" });
    await expect(useLootClaims().ackSplit("s1")).rejects.toThrow("not yours");
    expect(invalidated()).toEqual([]);
  });
});
