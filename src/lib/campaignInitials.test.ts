import { describe, expect, it } from "vitest";
import { campaignInitials } from "./campaignInitials";

describe("campaignInitials", () => {
  // Bug caught: every "The ..." campaign reading as T-something, a lone article name going blank,
  // and a name that starts outside the basic plane being cut in half.
  it.each([
    ["The Kind Country", "KC"],
    ["A Song of Embers", "SO"],
    ["The", "T"],
    ["  waterdeep  ", "W"],
    ["𝔇ragon keep", "𝔇K"],
    ["", ""],
  ])("%j reads as %j", (name, initials) => {
    expect(campaignInitials(name)).toBe(initials);
  });
});
