import { describe, expect, it, vi, beforeEach } from "vitest";
import { useLevelUp } from "./useLevelUp";
import type { PartyMember } from "@/types/party.types";

const state = vi.hoisted(() => ({
  xp: false,
  campaign: { id: "c1", party_level: 5 as number | null },
  isDM: false,
  userId: "player-1",
}));

vi.mock("@/composables/rules/useOptionalRules", async () => {
  const { computed } = await import("vue");
  return { useIsRuleEnabled: () => computed(() => state.xp) };
});
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaign: state.campaign }) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ isDM: state.isDM, user: { id: state.userId } }) }));

const member = (over: Partial<PartyMember> = {}) =>
  ({ id: "m1", campaign_id: "c1", level: 4, unspent_levels: 0, experience_points: 0, owner_user_id: "player-1", is_dm_managed: false, ...over }) as PartyMember;

describe("useLevelUp", () => {
  beforeEach(() => {
    state.xp = false;
    state.campaign = { id: "c1", party_level: 5 };
    state.isDM = false;
  });

  // Bug: the party level above the character made the sheet offer Level Up before the DM had granted a level.
  it("offers nothing while no level is held, but says a level has been earned", () => {
    const { ready, earned, action } = useLevelUp(member());
    expect(ready.value).toBe(false);
    expect(earned.value).toBe("milestone");
    expect(action.value).toBeNull();
  });

  it("offers the player Level Up once a level is held", () => {
    const { ready, action } = useLevelUp(member({ unspent_levels: 1 }));
    expect(ready.value).toBe(true);
    expect(action.value).toBe("player");
  });

  // A character shown while another campaign is active (the pool, a detached sheet) must not read that campaign's
  // party level as its own.
  it("ignores the active campaign's party level for a character of another campaign", () => {
    expect(useLevelUp(member({ campaign_id: "c2" })).earned.value).toBeNull();
  });

  it("does not judge a character of another campaign by the active campaign's XP rule", () => {
    state.xp = true;
    expect(useLevelUp(member({ campaign_id: "c2", experience_points: 6500 })).earned.value).toBeNull();
  });

  it("reads XP, not the party level, in an Experience campaign", () => {
    state.xp = true;
    expect(useLevelUp(member({ experience_points: 0 })).earned.value).toBeNull();
    // PHB 2014 advancement: 6,500 XP is 5th level.
    expect(useLevelUp(member({ experience_points: 6500 })).earned.value).toBe("experience");
  });

  // A level the DM granted is in `level`, so the earned prompt stops once it is held.
  it("stops saying a level is earned once the level is held", () => {
    expect(useLevelUp(member({ level: 5, unspent_levels: 1 })).earned.value).toBeNull();
  });

  it("does not offer the DM a player's character", () => {
    state.isDM = true;
    state.userId = "dm-1";
    expect(useLevelUp(member({ unspent_levels: 1 })).action.value).toBeNull();
  });

  // Bug: a player whose character had earned a level was shown a button that did nothing, or none and no word.
  it("tells a player with an earned level to wait, and a DM with their own character to give it", () => {
    expect(useLevelUp(member()).grantAction.value).toBe("wait");
    state.isDM = true;
    state.userId = "dm-1";
    expect(useLevelUp(member({ owner_user_id: "dm-1" })).grantAction.value).toBe("give");
    expect(useLevelUp(member({ owner_user_id: "dm-1", unspent_levels: 1 })).grantAction.value).toBeNull();
  });
});
