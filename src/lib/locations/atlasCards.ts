/**
 * The two floating cards of the Atlas and the part of the map they leave free
 * (#1460, design 13, frames 03 and 05). All in CSS px, measured off the screen.
 */
import type { Insets } from "./mapPose";

/** From this width both cards fit at once: 1440 with the app sidebar open, narrower with it folded. */
export const BOTH_CARDS_MIN_WIDTH = 1200;
/** A card's distance from the screen's edge, and the air kept beside an open one. */
export const CARD_GAP = 12;
/** What the right edge keeps clear while the chat tab shows. */
export const CHAT_TAB_INSET = 46;

export function bothCardsFit(containerWidth: number): boolean {
  return containerWidth >= BOTH_CARDS_MIN_WIDTH;
}

/** What the open cards and the chat tab cover, so the map can aim into what is left. Folded slips count nothing. */
export function freeInsets(i: {
  placesOpen: boolean;
  placesWidth: number;
  detailsOpen: boolean;
  detailsWidth: number;
  chatTab: boolean;
  top: number;
  bottom: number;
}): Insets {
  return {
    top: i.top,
    bottom: i.bottom,
    left: CARD_GAP + (i.placesOpen ? i.placesWidth + CARD_GAP : 0),
    right: (i.chatTab ? CHAT_TAB_INSET : CARD_GAP) + (i.detailsOpen ? i.detailsWidth + CARD_GAP : 0),
  };
}

/** On a phone the map's own slips (the crumb row, frames 17 and 28) take the top of the screen: 3.5rem at the default font size. */
export const PHONE_TOP_INSET = 56;

/**
 * Below `lg` the one card is a bottom sheet over the map (frames 17 and 18), so the map aims into what the sheet
 * leaves: all the way down to its top edge, and under the crumb row. `sheetPx` is 0 while there is no place to read.
 */
export function phoneFreeInsets(sheetPx: number): Insets {
  return { top: PHONE_TOP_INSET, right: CARD_GAP, left: CARD_GAP, bottom: CARD_GAP + sheetPx };
}

export type AtlasTab = "places" | "notice-boards";

/** A place in the address always wins, so a place link or the /locations/:id redirect never lands on the boards. */
export function atlasTabOf(query: Record<string, unknown>): AtlasTab {
  return !query.at && query.tab === "notice-boards" ? "notice-boards" : "places";
}

/** Design 13 frame 26: the places card widens for the boards. */
export const BOARDS_CARD_WIDTH = 640;
/** The details card at rest, and widened or writing (frames 03 and 04). */
export const DETAILS_CARD_WIDTH = { narrow: 380, wide: 680 } as const;

/** How wide the open places card stands, for the card itself and for the free rect beside it. */
export function placesCardWidth(tab: AtlasTab, placesWidth: number): number {
  return tab === "notice-boards" ? BOARDS_CARD_WIDTH : placesWidth;
}
