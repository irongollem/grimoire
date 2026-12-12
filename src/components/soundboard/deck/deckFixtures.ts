import type { DeckCellView, DeckLaneView } from "@/lib/audio/deck/deckSurface";

/** A cell with sensible defaults, for the dev catalogue and the tests. */
export function fixtureCell(over: Partial<DeckCellView> = {}): DeckCellView {
  return {
    lane: 0,
    row: 0,
    padId: "pad-1",
    guest: null,
    kind: "sound",
    category: "effects",
    name: "Door slam",
    light: "ready",
    loop: false,
    mode: "trigger",
    modeWord: "Once",
    takes: 0,
    nextTake: 0,
    progress: 0,
    volume: 0.7,
    soloed: false,
    blockedReason: null,
    art: null,
    count: null,
    sceneLayers: null,
    trackName: null,
    mixDiffers: false,
    meta: null,
    keyLabel: null,
    ...over,
  };
}

/** A slot with nothing in it. */
export function fixtureEmpty(lane = 0, row = 0): DeckCellView {
  return fixtureCell({
    lane,
    row,
    padId: null,
    kind: null,
    category: null,
    name: "",
    light: "off",
    takes: 0,
    volume: 0,
  });
}

export function fixtureLanes(): DeckLaneView[] {
  const names = ["Tavern", "Road", "Dungeon", "Combat", "Town", "Weather", "Stings", "Spare"];
  return names.map((name, i) => ({
    name,
    rule: i % 3 === 0 ? "one" : "together",
    feed: i === 0 ? "music" : null,
    category: i % 3 === 0 ? "music" : i % 3 === 1 ? "ambient" : "effects",
  }));
}
