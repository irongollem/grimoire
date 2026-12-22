// @vitest-environment happy-dom
import { effectScope, nextTick, ref } from "vue";
import { describe, expect, it } from "vitest";
import type { MapPin } from "@/types/location.types";
import { useAtlasPlacing } from "./useAtlasPlacing";

const child = (id: string, parent_id: string | null = null) =>
  ({ id, name: `Place ${id}`, location_type: "building", image_url: null, parent_id, parent_chain: [] }) as never;
const pin = (id: string): MapPin => ({ child_location_id: id, child_name: id, child_type: "building", child_image_url: null, x: 0.5, y: 0.5, visible_to_players: true });

function setup(unplaced = [child("a"), child("b")], pins: MapPin[] = [], spots?: () => Promise<{ name: string; x: number; y: number }[]>) {
  const state = { pins: ref(pins), unplaced: ref(unplaced), scope: ref(1) };
  const writes: MapPin[][] = [];
  const scope = effectScope();
  const placing = scope.run(() => useAtlasPlacing({ pins: state.pins, unplaced: state.unplaced as never, scope: () => state.scope.value, spots }))!;
  return { ...state, placing, writes };
}

describe("useAtlasPlacing", () => {
  // Bug: ghosts written as soon as Place all is pressed (frame 11: nothing is written until Accept).
  it("writes nothing until Accept, then adds one pin per ghost to the existing pins in one assignment", async () => {
    const s = setup([child("a"), child("b")], [pin("old")]);
    await s.placing.start();
    expect(s.pins.value.map((p) => p.child_location_id)).toEqual(["old"]);
    expect(s.placing.ghosts.value).toHaveLength(2);
    s.placing.accept();
    expect(s.pins.value.map((p) => p.child_location_id)).toEqual(["old", "a", "b"]);
    expect(s.placing.active.value).toBe(false);
  });

  // Bug: Cancel leaving ghosts that a later Accept writes.
  it("writes nothing after Cancel", async () => {
    const s = setup();
    await s.placing.start();
    s.placing.cancel();
    s.placing.accept();
    expect(s.pins.value).toEqual([]);
  });

  // Bug: a dragged ghost written where it was spread, or dragged off the map.
  it("writes a dragged ghost where it was dropped, kept on the map", async () => {
    const s = setup();
    await s.placing.start();
    s.placing.move("a", { x: 1.4, y: 0.25 });
    s.placing.accept();
    expect(s.pins.value.find((p) => p.child_location_id === "a")).toMatchObject({ x: 1, y: 0.25 });
  });

  // Bug: ghosts of one place surviving a move to another place and written there.
  it("drops its ghosts when the table moves to another place", async () => {
    const s = setup();
    await s.placing.start();
    s.scope.value = 2;
    await nextTick();
    expect(s.placing.active.value).toBe(false);
    expect(s.placing.ghosts.value).toEqual([]);
  });

  // Bug: a place inside another unplaced place given a pin of its own (it stays in "Left over").
  it("leaves a place under another unplaced one over, and does not write it", async () => {
    const s = setup([child("mill"), child("cellar", "mill")]);
    await s.placing.start();
    expect(s.placing.leftOver.value.map((l) => l.id)).toEqual(["cellar"]);
    s.placing.accept();
    expect(s.pins.value.map((p) => p.child_location_id)).toEqual(["mill"]);
  });

  // Bug: a place named like a drawn landmark spread somewhere else, or the sentence's count (matched) left at 0.
  it("puts a place on the landmark of its name and spreads the rest", async () => {
    const s = setup([child("a"), child("b")], [], async () => [{ name: "place a", x: 0.31, y: 0.62 }]);
    await s.placing.start();
    expect(s.placing.ghosts.value.find((g) => g.id === "a")).toMatchObject({ x: 0.31, y: 0.62, matched: true });
    expect(s.placing.ghosts.value.find((g) => g.id === "b")?.matched).toBe(false);
    expect(s.placing.matched.value).toBe(1);
  });

  // Bug: a failed landmark read leaving Place all dead instead of spreading.
  it("spreads everything when the landmarks cannot be read", async () => {
    const s = setup([child("a")], [], () => Promise.reject(new Error("worker")));
    await s.placing.start();
    expect(s.placing.ghosts.value).toHaveLength(1);
    expect(s.placing.matched.value).toBe(0);
  });

  // Bug: Cancel pressed while the landmarks were still being read, then the ghosts coming up anyway.
  it("shows nothing when cancelled before the landmarks come back", async () => {
    let answer!: (spots: never[]) => void;
    const s = setup([child("a")], [], () => new Promise((resolve) => (answer = resolve)));
    const started = s.placing.start();
    s.placing.cancel();
    answer([]);
    await started;
    expect(s.placing.active.value).toBe(false);
    expect(s.placing.ghosts.value).toEqual([]);
  });
});
