import { describe, expect, it } from "vitest";
import { bothCardsFit, freeInsets } from "./atlasCards";

const freeWidth = (i: Partial<Parameters<typeof freeInsets>[0]>) => {
  const insets = freeInsets({ placesOpen: false, placesWidth: 300, detailsOpen: false, detailsWidth: 380, chatTab: true, top: 0, bottom: 0, ...i });
  return 1200 - insets.left - insets.right;
};

describe("Atlas cards", () => {
  // Bug: an inset forgotten or doubled, so the map aims under a card. The widths are frame 05's at 1440 with the sidebar open.
  it("leaves 1142px folded, 750 with details and 438 with both", () => {
    expect(freeWidth({})).toBe(1142);
    expect(freeWidth({ detailsOpen: true })).toBe(750);
    expect(freeWidth({ detailsOpen: true, placesOpen: true })).toBe(438);
  });

  // Bug: the chat tab's room kept when there is no tab, leaving a dead strip the map never centres into.
  it("keeps only the edge gap on the right without a chat tab", () => {
    expect(freeInsets({ placesOpen: false, placesWidth: 300, detailsOpen: false, detailsWidth: 380, chatTab: false, top: 3, bottom: 4 }))
      .toEqual({ top: 3, bottom: 4, left: 12, right: 12 });
  });

  // Bug: both cards allowed on a screen too narrow for them.
  it("fits both cards from 1200px and not a pixel under", () => {
    expect(bothCardsFit(1199)).toBe(false);
    expect(bothCardsFit(1200)).toBe(true);
  });
});
