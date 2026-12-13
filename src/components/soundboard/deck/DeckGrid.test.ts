import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import DeckGrid from "./DeckGrid.vue";
import { fixtureCell, fixtureEmpty, fixtureLanes } from "./deckFixtures";
import type { DeckCellView } from "@/lib/audio/deck/deckSurface";

function board(): DeckCellView[] {
  const out: DeckCellView[] = [];
  for (let row = 0; row < 2; row++) {
    for (let lane = 0; lane < 8; lane++) {
      out.push(lane === 7 && row === 1 ? fixtureEmpty(lane, row) : fixtureCell({ lane, row, padId: `p${lane}-${row}`, name: `Pad ${lane}-${row}` }));
    }
  }
  return out;
}

function mountGrid(extra: Record<string, unknown> = {}) {
  return mount(DeckGrid, {
    props: { lanes: fixtureLanes(), cells: board(), rows: 2, size: "md", tool: "play", ...extra },
  });
}

describe("DeckGrid", () => {
  it("names the true lane and row on a press when the phone shows lanes 4 to 7", async () => {
    // A phone page starts at lane 4; reporting the column index (0) would fire the wrong pad.
    const w = mountGrid({ laneStart: 4, laneCount: 4 });
    const pad = w.find("[data-cell='5:1'] button");
    await pad.trigger("pointerdown", { button: 0 });
    await pad.trigger("pointerup");
    expect(w.emitted("press")).toEqual([[{ lane: 5, row: 1 }]]);
    expect(w.emitted("release")).toEqual([[{ lane: 5, row: 1 }]]);
  });

  it("draws only the lanes in the window", () => {
    const w = mountGrid({ laneStart: 4, laneCount: 4 });
    expect(w.findAll("[data-cell]")).toHaveLength(8);
    expect(w.find("[data-cell='3:0']").exists()).toBe(false);
    expect(w.find("[data-cell='4:0']").exists()).toBe(true);
  });

  it("the one-row bar on row 2 draws that row and a press names it, not the top row", async () => {
    // Filtering on `row < rows` alone would draw the top row whatever the bar was showing.
    const w = mountGrid({ rows: 1, rowStart: 1 });
    expect(w.findAll("[data-cell]")).toHaveLength(8);
    expect(w.find("[data-cell='0:0']").exists()).toBe(false);
    const pad = w.find("[data-cell='2:1'] button");
    await pad.trigger("pointerdown", { button: 0 });
    await pad.trigger("pointerup");
    expect(w.emitted("press")).toEqual([[{ lane: 2, row: 1 }]]);
  });

  it("leaves lane headers inert while playing and makes them buttons while editing", async () => {
    const play = mountGrid();
    expect(play.findAll("[role=row] button")).toHaveLength(0);
    const build = mountGrid({ editing: true });
    await build.findAll("[role=row] button")[2]?.trigger("click");
    expect(build.emitted("laneActivate")).toEqual([[2]]);
  });

  it("reports a drop on the slot it landed on, and only while editing", async () => {
    const build = mountGrid({ editing: true });
    await build.find("[data-cell='7:1']").trigger("drop");
    expect(build.emitted("drop")?.[0]?.[0]).toMatchObject({ lane: 7, row: 1 });
    const play = mountGrid();
    await play.find("[data-cell='7:1']").trigger("drop");
    expect(play.emitted("drop")).toBeUndefined();
  });

  it("accepts a dragged pad over a slot only while editing", () => {
    // Bug: a dragover that is not cancelled refuses the drop; one that is cancelled while locked lets a drag land on a locked deck.
    const over = (w: ReturnType<typeof mountGrid>) => {
      const event = new Event("dragover", { bubbles: true, cancelable: true });
      w.get("[data-cell='7:1']").element.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(over(mountGrid({ editing: true }))).toBe(true);
    expect(over(mountGrid())).toBe(false);
  });

  it("selects an empty slot with a null pad id so the builder can fill it", async () => {
    const w = mountGrid({ editing: true });
    await w.find("[data-cell='7:1'] button").trigger("click");
    expect(w.emitted("select")).toEqual([[{ lane: 7, row: 1, padId: null }]]);
  });

  it("re-emits the quill, the sheet hold, next track and keep-mix with the pad's own coordinates", async () => {
    // Bug: a phone page starting at lane 4 reported column indexes, so the sheet opened on the wrong pad.
    vi.useFakeTimers();
    const cells = board().map((c) => (c.lane === 5 && c.row === 1 ? { ...c, kind: "playlist" as const, category: "music" as const, light: "playing" as const, mixDiffers: true } : c));
    const w = mountGrid({ cells, laneStart: 4, laneCount: 4, editing: true, holdToEdit: true });
    await w.get("[data-cell='5:1'] [data-pad-quill]").trigger("click");
    await w.get("[data-cell='5:1'] [data-next-track]").trigger("click");
    await w.get("[data-cell='5:1'] [data-mix-dot]").trigger("click");
    expect(w.emitted("edit")?.[0]?.[0]).toMatchObject({ padId: "p5-1" });
    expect(w.emitted("nextTrack")).toEqual([[{ lane: 5, row: 1 }]]);
    expect(w.emitted("keepMix")).toEqual([[{ padId: "p5-1" }]]);
    const pad = w.get("[data-cell='6:0'] [data-pad-state]").element;
    pad.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1, button: 0, pointerType: "touch", clientX: 5, clientY: 5 }));
    vi.advanceTimersByTime(600);
    expect(w.emitted("hold")).toEqual([[{ lane: 6, row: 0, padId: "p6-0" }]]);
    vi.useRealTimers();
  });

  it("Keep on a guest names its slot and does not press the pad", async () => {
    // Bug: Keep shared the pad's press area, so keeping a guest also stopped it; or it named the wrong slot.
    const guest = fixtureCell({
      lane: 2,
      row: 1,
      padId: null,
      guest: { sourceId: "fight:1", label: "Goblin ambush", target: "playlist-1" },
    });
    const cells = board().map((c) => (c.lane === 2 && c.row === 1 ? guest : c));
    const w = mountGrid({ cells });
    const keep = w.find("[data-cell='2:1'] [data-guest-keep]");
    await keep.trigger("pointerdown", { button: 0 });
    await keep.trigger("click");
    expect(w.emitted("keep")).toEqual([[{ lane: 2, row: 1 }]]);
    expect(w.emitted("press")).toBeUndefined();
    expect(w.find("[data-cell='3:1'] [data-guest-keep]").exists()).toBe(false);
  });
});
