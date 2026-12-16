import { describe, expect, it } from "vitest";
import { shouldOfferAiChoice, shouldOfferProReoffer, shouldReaskAiChoice, shouldShowAiUseNotice } from "./aiNoticeRules";
import type { Campaign } from "@/types/campaign.types";

function campaign(
  overrides: Partial<Pick<Campaign, "ai_level" | "user_id">> = {},
): Pick<Campaign, "ai_level" | "user_id"> {
  return { ai_level: null, user_id: "owner-1", ...overrides };
}

describe("shouldOfferAiChoice", () => {
  it("offers the chooser to the owner of a campaign that has never chosen", () => {
    expect(shouldOfferAiChoice(campaign(), "owner-1")).toBe(true);
  });

  it("does not offer it to a non-owner (player or co-DM) of an unchosen campaign", () => {
    expect(shouldOfferAiChoice(campaign(), "someone-else")).toBe(false);
  });

  it("does not offer it once the campaign already explicitly chose true", () => {
    expect(shouldOfferAiChoice(campaign({ ai_level: "everything" }), "owner-1")).toBe(false);
  });

  it("does not offer it once the campaign already explicitly chose false", () => {
    expect(shouldOfferAiChoice(campaign({ ai_level: "search" }), "owner-1")).toBe(false);
  });

  // Bug: a DM who chose no AI at all is nagged to turn it on because they pay (#1449).
  it("does not offer it for a campaign the owner set to no AI", () => {
    expect(shouldOfferProReoffer(campaign({ ai_level: "none" }), "owner-1", true, false)).toBe(false);
  });

  it("does not offer it when there is no signed-in user", () => {
    expect(shouldOfferAiChoice(campaign(), undefined)).toBe(false);
    expect(shouldOfferAiChoice(campaign(), null)).toBe(false);
  });
});

describe("shouldOfferProReoffer", () => {
  it("offers the re-ask to a Pro owner who previously declined AI", () => {
    expect(shouldOfferProReoffer(campaign({ ai_level: "search" }), "owner-1", true, false)).toBe(true);
  });

  it("does not offer it once the re-ask has already been answered", () => {
    expect(shouldOfferProReoffer(campaign({ ai_level: "search" }), "owner-1", true, true)).toBe(false);
  });

  it("does not offer it to a free (non-Pro) owner", () => {
    expect(shouldOfferProReoffer(campaign({ ai_level: "search" }), "owner-1", false, false)).toBe(false);
  });

  it("does not offer it to a non-owner (player or co-DM)", () => {
    expect(shouldOfferProReoffer(campaign({ ai_level: "search" }), "someone-else", true, false)).toBe(false);
  });

  it("does not offer it for a never-chosen (null) campaign — that's shouldOfferAiChoice's case", () => {
    expect(shouldOfferProReoffer(campaign({ ai_level: null }), "owner-1", true, false)).toBe(false);
  });

  it("does not offer it for a campaign where AI is already enabled", () => {
    expect(shouldOfferProReoffer(campaign({ ai_level: "everything" }), "owner-1", true, false)).toBe(false);
  });

  it("does not offer it when there is no signed-in user", () => {
    expect(shouldOfferProReoffer(campaign({ ai_level: "search" }), undefined, true, false)).toBe(false);
    expect(shouldOfferProReoffer(campaign({ ai_level: "search" }), null, true, false)).toBe(false);
  });
});

describe("shouldShowAiUseNotice", () => {
  it("shows a DM the notice for an AI-on campaign they have not acknowledged", () => {
    expect(shouldShowAiUseNotice({ ai_level: "everything" }, true, false)).toBe(true);
  });

  it("never shows it to a player, however the campaign is set", () => {
    expect(shouldShowAiUseNotice({ ai_level: "everything" }, false, false)).toBe(false);
  });

  it("stays quiet once acknowledged, and for a campaign that is not AI-on", () => {
    expect(shouldShowAiUseNotice({ ai_level: "everything" }, true, true)).toBe(false);
    expect(shouldShowAiUseNotice({ ai_level: null }, true, false)).toBe(false);
    expect(shouldShowAiUseNotice({ ai_level: "search" }, true, false)).toBe(false);
  });
});

describe("shouldReaskAiChoice", () => {
  // Bugs (#1449): the second ask reaching a co-DM or player, or a campaign that was never switched off.
  it.each([
    [true, "owner-1", true],
    [true, "someone-else", false],
    [true, null, false],
    [false, "owner-1", false],
  ])("pending %s, seen by %s: %s", (ai_level_reask, viewer, asked) => {
    expect(shouldReaskAiChoice({ ai_level_reask, user_id: "owner-1" }, viewer)).toBe(asked);
  });
});
