import { describe, expect, it } from "vitest";
import { weaveClaims, weaveOpenPlaces, weaveWalls } from "@/mapwright/lib/town/baselineWalls";
import type { Claims, Corridor, OpenPlace, RawLandmark } from "@/mapwright/lib/town/stageTypes";
import type { Point } from "@/mapwright/public/types";

/** The paint is to the east: everything with x above 500 is near it. */
const near = ([x]: Point) => x > 500;

const wall = (runs: Point[][], gatePins?: Corridor["gatePins"]): Corridor => ({ ring: 1, born: 0.3, runs, ...(gatePins ? { gatePins } : {}) });

describe("a wall ring on the baseline and on the painted ground", () => {
  const ring: Point[] = [[0, 0], [400, 0], [800, 0], [800, 400], [400, 400], [0, 400], [0, 0]];

  it("is the baseline's exactly where the paint does not reach, and the painted run's where it does", () => {
    // Bug: the ring of a town with a pond on its edge redrawn whole, a wall that moved 1,900 m from the brush.
    const painted = wall([[[0, 0], [400, 20], [800, 0], [820, 200], [800, 400], [400, 380], [0, 400], [0, 0]]]);
    const [woven] = weaveWalls([wall([ring])], [painted], near);
    // The far vertices are the baseline's own, the near ones the painted run's, and the ring is still closed.
    expect(woven.runs[0]).toEqual([[0, 0], [400, 0], [800, 0], [820, 200], [800, 400], [400, 400], [0, 400], [0, 0]]);
  });

  it("is the baseline's when no vertex of it is near", () => {
    const plain = wall([ring.map(([x, y]): Point => [x - 400, y])]);
    expect(weaveWalls([plain], [wall([[[0, 0], [10, 0], [0, 0]]])], near)).toEqual([plain]);
  });

  it("keeps the baseline's own stretch where the painted wall does not come near it", () => {
    // Bug: a stretch of wall dropped, and a chord drawn across the town, where the painted ring had nothing to give.
    const painted = wall([[[0, 0], [400, 0], [0, 400], [0, 0]]]);
    const [woven] = weaveWalls([wall([ring])], [painted], near);
    expect(woven.runs[0]).toEqual(ring);
  });

  it("takes the pins of the painted ring only where it is near", () => {
    const own = wall([ring], [{ pin: "far", at: [0, 0] }, { pin: "mine", at: [800, 0] }]);
    const theirs = wall([ring], [{ pin: "far", at: [0, 0] }, { pin: "mine", at: [800, 0] }, { pin: "new", at: [820, 200] }]);
    const [woven] = weaveWalls([own], [theirs], near);
    expect(woven.gatePins?.map((g) => g.pin).sort()).toEqual(["far", "mine", "new"]);
    const dropped = weaveWalls([own], [wall([ring], [])], near)[0];
    expect(dropped.gatePins?.map((g) => g.pin)).toEqual(["far"]);
  });

  it("goes round an open run the same way", () => {
    const plain = wall([[[0, 0], [300, 0], [600, 0], [900, 0], [1200, 0]]]);
    const painted = wall([[[0, 0], [300, 5], [600, 100], [900, 100], [1200, 0]]]);
    const [woven] = weaveWalls([plain], [painted], near);
    expect(woven.runs[0]).toEqual([[0, 0], [300, 0], [600, 100], [900, 100], [1200, 0]]);
  });
});

const landmark = (kind: RawLandmark["kind"], at: Point, pin: string | null = null): RawLandmark =>
  ({ id: `${kind}${at}`, kind, at, angle: 0, radius: 10, pin, stages: [] }) as unknown as RawLandmark;

const claims = (landmarks: RawLandmark[], over: Partial<Claims> = {}): Claims => ({
  landmarks,
  plaza: { x: 0, y: 0, angle: 0, halfWidth: 1, halfDepth: 1 },
  reserves: landmarks.map((l) => ({ x: l.at[0], y: l.at[1], r: l.radius })),
  square: { id: "sq", stages: [] },
  notes: [],
  ...over,
});

describe("the landmarks of the baseline and of the painted ground", () => {
  it("are the baseline's beyond the paint, the painted run's under it, and none where the paint left no ground", () => {
    // Bug: a temple, a keep and a well removed or moved 350 m from the brush, because the whole claim was redone.
    const plain = claims([landmark("temple", [100, 0]), landmark("keep", [600, 0]), landmark("well", [700, 50])]);
    const painted = claims([landmark("temple", [105, 0]), landmark("keep", [650, 0])]);
    const woven = weaveClaims(plain, painted, near);
    expect(woven.landmarks.map((l) => l.id)).toEqual(["temple100,0", "keep650,0"]);
    // The ground a landmark keeps for itself goes with it.
    expect(woven.reserves.map((r) => r.x)).toEqual([100, 650]);
  });

  it("holds one of a kind unless each is pinned, the painted one when the paint drew it in", () => {
    // Bug: the baseline's far keep and the keep the painted run set on a painted cliff's crest both standing.
    const woven = weaveClaims(claims([landmark("mill", [100, 0])]), claims([landmark("mill", [600, 0])]), near);
    expect(woven.landmarks.map((l) => l.at)).toEqual([[600, 0]]);
    expect(woven.reserves.map((r) => r.x)).toEqual([600]);
    const pins = weaveClaims(claims([landmark("well", [100, 0], "a")]), claims([landmark("well", [600, 0], "b")]), near);
    expect(pins.landmarks.map((l) => l.pin)).toEqual(["a", "b"]);
  });

  it("takes the painted square only when the paint reaches the plaza", () => {
    const [plain, painted] = [claims([], { square: { id: "plain", stages: [] } }), claims([], { square: { id: "painted", stages: [] } })];
    expect(weaveClaims(plain, painted, near).square.id).toBe("plain");
    const atPlaza = { ...plain, plaza: { ...plain.plaza, x: 600 } };
    expect(weaveClaims(atPlaza, painted, near).square.id).toBe("painted");
  });
});

describe("the open places of the baseline and of the painted ground", () => {
  const place = (x: number, id: string): OpenPlace => ({ x, y: 0, radius: 5, square: { id, stages: [] } });
  it("are the baseline's beyond the paint and the painted run's under it", () => {
    const woven = weaveOpenPlaces([place(100, "a"), place(600, "b")], [place(110, "c"), place(620, "d")], near);
    expect(woven.map((o) => o.square.id)).toEqual(["a", "d"]);
  });
});
