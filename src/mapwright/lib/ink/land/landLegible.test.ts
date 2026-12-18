import { describe, expect, it } from "vitest";
import { clearedByRegion, readable, ownersOf } from "@/mapwright/lib/ink/land/landFarmland";
import { countOf, laid, spied, viewAt } from "@/mapwright/lib/ink/land/landDrawKit";
import type { LandCandidate } from "@/mapwright/lib/ink/land/landLabelCandidates";
import { nearness, realmFont } from "@/mapwright/lib/ink/land/landLabelKit";
import { landLabels, placeLand } from "@/mapwright/lib/ink/land/landLabels";
import { peakFloor, placeMountains } from "@/mapwright/lib/ink/land/landMountains";
import { drawHamlets, hamletsIn } from "@/mapwright/lib/ink/land/landRegion";
import { landDrawOf } from "@/mapwright/lib/ink/land/landScene";
import { landInput, testLand } from "@/mapwright/lib/ink/land/landSceneKit";
import { canvasScale } from "@/mapwright/lib/ink/land/landStampKit";
import type { LandSceneDetail } from "@/mapwright/lib/ink/land/landTypes";
import { landDetail } from "@/mapwright/lib/land/detail";
import { landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import type { LandField, LandSettlement } from "@/mapwright/public/land";
import type { Point } from "@/mapwright/public/types";

const model = testLand();
const hamlet = (id: string, x: number, y: number): LandSettlement => ({ id, x, y, tier: 0, born: 0.1, site: "plain", name: id, realm: -1 });
const plot = (of: string, [x, y]: Point): LandField => ({ of, kind: "tilled", born: 0.2, ring: [[x - 400, y - 250], [x + 400, y - 250], [x + 400, y + 250], [x - 400, y + 250]] });

describe("the open ground round a region's farms", () => {
  const view = viewAt(0, 0, 100_000);
  const detail: LandSceneDetail = { grid: model.grid, hamlets: [hamlet("h", 0, 0)], tracks: [], fields: [plot("h", [1500, 0]), plot("h", [1500, 2500])] };
  const draw = spied({ view, detail }).draw;
  const grownMiddle = (f: LandField): Point => {
    const ring = readable(f.ring, ownersOf(draw).get(f.of) ?? null, view.width);
    return [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
  };

  it("runs unbroken between two fields of one hamlet, and ends beyond them", () => {
    // Bug: one disc per field and per hamlet (clearedByRegion), so a farm's cleared ground is polka dots in the wood.
    const cleared = clearedByRegion(draw);
    const [a, b] = (detail.fields ?? []).map(grownMiddle);
    expect(Math.abs(a[1] - b[1])).toBeGreaterThan(8_000);
    for (const t of [0.25, 0.5, 0.75]) expect(cleared(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t), `at ${t} of the way`).toBe(true);
    expect(cleared(a[0], a[1])).toBe(true);
    // Bug: everything cleared, so the region has no wood at all.
    expect(cleared(60_000, 60_000)).toBe(false);
    expect(cleared(-40_000, -3_000)).toBe(false);
  });

  it("clears only what the year has founded", () => {
    // Bug: fields cleared before their founding year.
    const early = clearedByRegion(spied({ view, detail, growth: 0.05 }).draw);
    const [a] = (detail.fields ?? []).map(grownMiddle);
    expect(early(a[0], a[1])).toBe(false);
  });
});

describe("a region's hamlets are never unnamed black blobs", () => {
  const near = viewAt(0, 0, 100_000);
  const three = ["a", "b", "c"].map((id, i) => hamlet(id, i * 6000, 0));
  const house = (width: number) => {
    const d = spied({ view: viewAt(0, 0, width), detail: { grid: model.grid, hamlets: three, tracks: [], fields: [] } });
    laid((sink) => drawHamlets(d.draw, sink));
    return countOf(d.pen, "house");
  };

  it("are one house each on a wide view, and a cluster only near", () => {
    // Bug: a cluster of two to four houses at a scale of a few units, which is a smudge of ink nobody can name.
    expect(house(near.width)).toBe(3);
    expect(house(30_000)).toBeGreaterThan(3);
  });

  it("are all offered a name on a region, up to the bound, and each is placed or listed as dropped", () => {
    // Bug: only the nearest sixteen offered a name, so the rest were bare marks and nobody could tell what they were.
    const recipe = rolledLand({ seed: 7 });
    const land = landOf(recipe);
    const view = { cx: -96_256, cy: -32_768, width: 100_000 };
    const d = landDrawOf(landInput({ model: land, detail: landDetail(land, recipe, view), view, seed: 7 }));
    const ids = hamletsIn(d).map((h) => `place:${h.id}`);
    expect(ids.length).toBeGreaterThan(20);
    expect(ids.length).toBeLessThanOrEqual(120);
    const { placed, dropped } = landLabels(d, []);
    const seen = new Set([...placed.map((l) => l.id), ...dropped]);
    for (const id of ids) expect(seen.has(id), id).toBe(true);
    expect(placed.filter((l) => ids.includes(l.id)).length).toBeGreaterThan(16);
  });
});

describe("a region's mountains", () => {
  const recipe = rolledLand({ seed: 7 });
  const land = landOf(recipe);
  const view = { cx: -67_584, cy: 55_296, width: 60_000 };
  const d = landDrawOf(landInput({ model: land, detail: landDetail(land, recipe, view), view, seed: 7 }));

  it("have no peak below the view's floor, so a range is not a wallpaper of tiny ones", () => {
    // Bug: every level's peaks drawn down to 2.2 units, a hundred small peaks where there are twenty bold ones.
    const floor = peakFloor(canvasScale(d));
    const stamps = placeMountains(d);
    expect(stamps.filter((s) => s.kind === "mountain").length).toBeGreaterThan(20);
    for (const s of stamps) expect(s.z, s.kind).toBeGreaterThanOrEqual(floor * (s.kind === "mountain" ? 1 : 0.4) - 1e-9);
    expect(floor).toBeGreaterThan(20);
  });

  it("keep the whole land's floor where the whole land is drawn", () => {
    // Bug: the region's floor applied to the whole land, which is approved as it is, and would thin its ranges.
    expect(peakFloor(1.1)).toBeLessThan(3);
    expect(peakFloor(10)).toBeGreaterThan(peakFloor(4));
  });
});

describe("a realm's name on a region", () => {
  const recipe = rolledLand({ seed: 7 });
  const land = landOf(recipe);
  const draw = (width: number) => {
    const view = { cx: -96_256, cy: -32_768, width };
    return landDrawOf(landInput({ model: land, detail: width < 176_000 ? landDetail(land, recipe, view) : undefined, view, seed: 7 }));
  };
  const realm = (d: ReturnType<typeof draw>): LandCandidate => ({
    id: "realm:x",
    kind: "realm",
    weight: 85,
    born: 0,
    text: "Kingdom",
    font: realmFont(d.fonts, 20),
    rgb: [0, 0, 0],
    alpha: 1,
    anchor: [0, 0],
    owner: null,
    ground: "land",
    place: { form: "axis", x: d.sheet.width / 2, y: d.sheet.height / 2, axes: [[1, 0]] },
  });
  const share = (boxes: readonly { x0: number; x1: number; y0: number; y1: number }[], half: number) => boxes.filter((b) => (b.x0 + b.x1) / 2 < half).length / boxes.length;

  it("keeps off the peaks, and stands elsewhere or is dropped", () => {
    // Bug: a realm's name lettered across a range (the load only ever ranked spots, so a name on peaks was taken when no spot was open).
    const d = draw(100_000);
    expect(nearness(d)).toBeGreaterThan(2.5);
    const half = d.sheet.width / 2;
    const peaks = (b: { x0: number; x1: number }) => ((b.x0 + b.x1) / 2 < half ? 1 : 0);
    const free = placeLand(d, [realm(d)], [], [], () => 0, () => 0).placed[0];
    expect(share(free.boxes, half), "control: wanted spot straddles the middle").toBeGreaterThan(0.2);
    const kept = placeLand(d, [realm(d)], [], [], () => 0, peaks).placed[0];
    if (kept) expect(share(kept.boxes, half)).toBeLessThan(0.1);
  });

  it("is placed as it was on the whole land", () => {
    // Bug: the region's rule on the whole land, which dropped every realm name of three seeds in five.
    const d = draw(600_000);
    expect(nearness(d)).toBeLessThan(2.5);
    const all = placeLand(d, [realm(d)], [], [], () => 0, () => 1).placed;
    expect(all).toHaveLength(1);
  });
});
