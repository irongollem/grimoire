import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMapLocks } from "@/mapwright/composables/useMapLocks";
import type { TownLock } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const SLOP = { tapSlopMetres: 5 };

const lockOf = (id: string, ring: Point[], trees = [ring[0][0], ring[0][1], 2, 0, 2, 0]): TownLock => ({
  id,
  ring,
  roads: [],
  lots: [],
  buildings: [],
  landmarks: [],
  squares: [],
  trees,
  walls: [],
  names: {},
});

const RING: Point[] = [
  [0, 0],
  [100, 0],
  [100, 100],
  [0, 100],
];

function setup(start: TownLock[] = [], answer: (id: string, ring: Point[]) => Promise<TownLock> = async (id, ring) => lockOf(id, ring)) {
  let locks = start;
  let town = {};
  let fits = true;
  let ids = 0;
  const take = vi.fn(answer);
  const commit = vi.fn((next: TownLock[]) => {
    locks = next;
    town = {};
  });
  const tool = useMapLocks({
    locks: () => locks,
    town: () => town,
    take,
    fits: () => fits,
    commit,
    newId: () => `l${++ids}`,
  });
  tool.on.value = true;
  const drag = async (...points: Point[]) => {
    tool.begin(points[0], SLOP);
    points.slice(1).forEach(tool.to);
    tool.end();
    await vi.runAllTimersAsync();
  };
  return { tool, take, commit, drag, now: () => locks, reroll: () => (town = {}), full: () => (fits = false) };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("locking", () => {
  it("a drawn ring locks what is inside it and selects the lock", async () => {
    const { tool, drag, now } = setup();
    await drag(...RING);
    expect(now().map((l) => l.id)).toEqual(["l1"]);
    expect(tool.selectedId.value).toBe("l1");
    expect(tool.draft.value).toBeNull();
  });

  it("does nothing while the tool is away", async () => {
    // Bug: scrolling over the map locking parts of it.
    const { tool, drag, take } = setup();
    tool.on.value = false;
    await drag(...RING);
    expect(take).not.toHaveBeenCalled();
  });

  it("refuses a slip of the finger and a ring into a locked part, without asking for a lock", async () => {
    const { tool, drag, take } = setup([lockOf("old", RING)]);
    await drag([500, 500], [508, 500], [508, 508]);
    expect(tool.refused.value).toBe("tooSmall");
    await drag([50, 50], [150, 50], [150, 150], [50, 150]);
    expect(tool.refused.value).toBe("overlap");
    expect(take).not.toHaveBeenCalled();
  });

  it("keeps no lock that holds nothing, that the recipe cannot store, or that the parser would drop", async () => {
    // Bug: a lock that shows on the map and is gone, or holds nothing, when the place is opened again.
    const empty = setup([], async (id, ring) => lockOf(id, ring, []));
    await empty.drag(...RING);
    expect([empty.tool.refused.value, empty.now()]).toEqual(["nothing", []]);
    const full = setup();
    full.full();
    await full.drag(...RING);
    expect([full.tool.refused.value, full.now()]).toEqual(["tooBig", []]);
    const broken = setup([], async (id, ring) => lockOf(id, ring, [NaN, 0, 0, 0, 0, 0]));
    await broken.drag(...RING);
    expect([broken.tool.refused.value, broken.now()]).toEqual(["tooBig", []]);
  });

  it("drops a lock taken from a town that has changed since, or for a place since left", async () => {
    // Bug: a lock of the last roll laid over the next one, or over another place's map.
    let answer!: (lock: TownLock) => void;
    const slow = () => new Promise<TownLock>((resolve) => (answer = resolve));
    const rolled = setup([], slow);
    await rolled.drag(...RING);
    rolled.reroll();
    answer(lockOf("l1", RING));
    await vi.runAllTimersAsync();
    expect(rolled.commit).not.toHaveBeenCalled();
    expect(rolled.tool.pending.value).toBe(false);

    const left = setup([], slow);
    await left.drag(...RING);
    left.tool.reset();
    answer(lockOf("l1", RING));
    await vi.runAllTimersAsync();
    expect(left.commit).not.toHaveBeenCalled();
  });

  it("says so when the lock could not be taken", async () => {
    const { tool, drag } = setup([], async () => Promise.reject(new Error("no")));
    await drag(...RING);
    expect([tool.refused.value, tool.pending.value]).toEqual(["failed", false]);
  });

  it("a tap selects the lock under it, Remove takes it off and Undo brings it back", async () => {
    const { tool, drag, now } = setup([lockOf("old", RING)]);
    await drag([50, 50]);
    expect(tool.selectedId.value).toBe("old");
    await drag([400, 400]);
    expect(tool.selectedId.value).toBeNull();
    await drag([50, 50]);
    tool.remove();
    expect(now()).toEqual([]);
    tool.undo();
    expect(now().map((l) => l.id)).toEqual(["old"]);
  });
});
