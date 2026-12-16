import { beforeEach, describe, expect, it, vi } from "vitest";
import { reactive } from "vue";

const auth = reactive({ currentRole: "dm" as "dm" | "player", get isPlayer() { return this.currentRole === "player"; } });
const campaign = reactive({ activeCampaignId: "c1" as string | null, canGenerate: true });
vi.mock("@/stores/auth", () => ({ useAuthStore: () => auth }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => campaign }));

const { useCanOpenFamiliar, useCanAskInWords, useCanOpenPlayerFamiliar } = await import("./useFamiliarAccess");

describe("useFamiliarAccess", () => {
  beforeEach(() => {
    auth.currentRole = "dm";
    campaign.activeCampaignId = "c1";
    campaign.canGenerate = true;
  });

  // Bugs caught: the Familiar gone for a DM without AI (or a child account) who should have the shelf; words offered
  // where every request would be refused; the player lens or a DM with no campaign getting a Familiar.
  it.each([
    { who: "a DM at Everything", role: "dm", cid: "c1", canGenerate: true, open: true, words: true },
    { who: "a DM at No AI, Smart search only, or a child account", role: "dm", cid: "c1", canGenerate: false, open: true, words: false },
    { who: "the player lens (the DM's Familiar reads DM prep)", role: "player", cid: "c1", canGenerate: true, open: false, words: false },
    { who: "a DM with no campaign", role: "dm", cid: null, canGenerate: true, open: false, words: false },
  ] as const)("$who: open $open, words $words", ({ role, cid, canGenerate, open, words }) => {
    auth.currentRole = role;
    campaign.activeCampaignId = cid;
    campaign.canGenerate = canGenerate;
    expect([useCanOpenFamiliar().value, useCanAskInWords().value]).toEqual([open, words]);
  });

  // Bugs caught: a DM given the player's Familiar (a second panel), or a player with no campaign given one.
  it.each([
    { role: "player", cid: "c1", open: true },
    { role: "player", cid: null, open: false },
    { role: "dm", cid: "c1", open: false },
  ] as const)("the player rule for a $role with campaign $cid is $open", ({ role, cid, open }) => {
    auth.currentRole = role;
    campaign.activeCampaignId = cid;
    expect(useCanOpenPlayerFamiliar().value).toBe(open);
  });
});
