/*
 * The ground a town stands on (stageTypes.ts, Ground): the kernel's terrain sampled once over the sheet at
 * lod 3, with what a town proposes on top (its river or the site's, the land of its recipe, a coast, dry
 * footing under pins).
 * Everything after the one window reads it, never the terrain again.
 */
import { rand01, randRange, stage } from "@/mapwright/lib/hash";
import { arcLengths, chaikin, nearestOnPolyline } from "@/mapwright/lib/polyline";
import type { Course } from "@/mapwright/lib/strokes";
import { compileTerrain, type GroundPin, type Proposal, type Terrain, type TerrainSpec } from "@/mapwright/lib/terrain";
import { direction } from "@/mapwright/lib/trig";
import { CRAG_APART, cragsOf } from "@/mapwright/lib/town/crags";
import { cliffFaceOf } from "@/mapwright/lib/town/cliffFace";
import { clamp, lerp, quantise, smoothstep, TOWN_HALF } from "@/mapwright/lib/town/params";
import type { Ground } from "@/mapwright/lib/town/stageTypes";
import { BANK_MARGIN, drainPuddles, indexCourses, waterBodies } from "@/mapwright/lib/town/water";
import type { Grid, TownLand, TownPinKind, TownRecipe } from "@/mapwright/public/town";
import type { Point, Rect, Seed, Stroke } from "@/mapwright/public/types";

const LOD = 3;
const WATER_DEPTH = 4;
/** Half the width of the seed's river where it crosses the sheet. */
const RIVER_HALF = 15;
const RIVER_REACH = 3200;
const RIVER_SPACING = 400;
const RIVER_DRIFT = 220;
const RIVER_JITTER = 300;
/*
 * A brushed river stands in for the town's own only when it could be the main river: a mouth radius of at least
 * MAIN_RADIUS (so it is at least about half as wide as the seed's river where it passes the town), at least
 * MAIN_LENGTH long (not a stub), and within MAIN_CORE of the middle of the sheet, where the town stands. The
 * core is wide enough that the seed's own river always lies in it. Any other river stroke is a brook: it is
 * added to the land and the town takes no notice of it.
 */
const MAIN_RADIUS = 0.6 * RIVER_HALF;
const MAIN_LENGTH = 400;
const MAIN_CORE = 400;
/** Metres over which a site's coast goes from the land's height to open sea. */
const SHORE = 40;
/** The noise each form of land is made of; lowland is what a recipe with no land has. */
const FORMS: Record<NonNullable<TownLand["form"]>, { relief: number; bias: number }> = {
  lowland: { relief: 10, bias: 12 },
  hills: { relief: 38, bias: 30 },
  mountains: { relief: 56, bias: 48 },
};
/** Mountains rise from a valley along the river: this much higher by VALLEY_FAR metres off its axis. */
const VALLEY_RISE = 220;
const VALLEY_NEAR = 800;
const VALLEY_FAR = 2200;
/** Ground this much below the land's usual height is fully mere on wet land. */
const MERE_FALL = 3;
/** No mere within this of the market (or the middle), fading in over MERE_FADE, so a town has ground to stand on. */
const DRY_HEART = 350;
const MERE_FADE = 100;
const SEA_DISTANCE = 700;
const SEA_LEAST = 150;
/** Metres the shore runs to each side of its nearest point, past the sheet's corners. */
const SHORE_REACH = 4000;
const SHORE_STEP = 200;
const SHORE_WOBBLE = 35;

const RIVER_END = stage("town.ground.riverEnd");
const RIVER_BEND = stage("town.ground.riverBend");
const SITE_BEND = stage("town.ground.siteRiverBend");
const SEA_BEARING = stage("town.ground.seaBearing");
const SEA_SHORE = stage("town.ground.seaShore");
/** Half sides of a small lake, toward the town and along the shore. */
const LAKE_DEEP = 420;
const LAKE_LONG = 560;
const LAKE_POINTS = 72;

/** Metres of dry ground under a pin. Docks belong on water and a gate on its wall, so they ask for none. */
const FOOTING: Partial<Record<TownPinKind, number>> = {
  temple: 40,
  keep: 60,
  mill: 20,
  well: 20,
  hall: 26,
  guildhall: 26,
  market: 70,
  place: 22,
};

/**
 * The mouth radius that leaves a river `half` wide on each side where it passes closest to the middle of the
 * sheet. The kernel tapers a river from source to mouth.
 */
function mouthRadius(path: readonly Point[], half: number): number {
  const along = arcLengths(path);
  const { segment, t } = nearestOnPolyline(path, 0, 0);
  const middle = lerp(along[segment], along[segment + 1], t);
  return half / (0.35 + 0.65 * Math.sqrt(middle / along[along.length - 1]));
}

export function isMainRiver({ paths, radius }: Stroke): boolean {
  const line = paths.flat();
  if (radius < MAIN_RADIUS || line.length === 0) return false;
  const along = arcLengths(line);
  return along[along.length - 1] >= MAIN_LENGTH && nearestOnPolyline(line, 0, 0).distance <= MAIN_CORE;
}

/** The town's own river, when nothing else says where the water runs: west to east across the sheet. */
function seedRiver(seed: Seed): Stroke {
  const west = randRange(seed, RIVER_END, 0, 0, -RIVER_DRIFT, RIVER_DRIFT);
  const east = randRange(seed, RIVER_END, 1, 0, -RIVER_DRIFT, RIVER_DRIFT);
  const count = (2 * RIVER_REACH) / RIVER_SPACING;
  const controls: Point[] = [];
  for (let i = 0; i <= count; i++) {
    const jitter = (rand01(seed, RIVER_BEND, i, 0) - 0.5) * RIVER_JITTER;
    controls.push([-RIVER_REACH + i * RIVER_SPACING, lerp(west, east, i / count) + jitter]);
  }
  // Smoothed here: the kernel cuts a path finely before rounding it, which keeps bends this long sharp.
  const path = chaikin(controls, 3);
  return { id: "proposed-river", kind: "river", paths: [path], radius: mouthRadius(path, RIVER_HALF) };
}

function siteRiver(seed: Seed, { enter, via, leave, width }: NonNullable<NonNullable<TownRecipe["site"]>["rivers"]>[number], index: number): Stroke {
  const controls: Point[] = [enter];
  const stops = via ? [enter, via, leave] : [enter, leave];
  for (let leg = 1; leg < stops.length; leg++) {
    const [ax, ay] = stops[leg - 1];
    const dx = stops[leg][0] - ax;
    const dy = stops[leg][1] - ay;
    const length = Math.sqrt(dx * dx + dy * dy);
    const count = Math.max(1, Math.ceil(length / RIVER_SPACING));
    for (let i = 1; i < count; i++) {
      const rand = rand01(seed, SITE_BEND, quantise(ax), quantise(ay), i);
      const offset = ((rand - 0.5) * RIVER_JITTER) / length;
      controls.push([ax + (dx * i) / count - dy * offset, ay + (dy * i) / count + dx * offset]);
    }
    controls.push(stops[leg]);
  }
  const path = chaikin(controls, 3);
  // A river of no length has no taper to measure; the kernel draws nothing for it either way.
  const radius = arcLengths(path)[path.length - 1] > 0 ? mouthRadius(path, width / 2) : width / 2;
  return { id: `site-river-${index}`, kind: "river", paths: [path], radius };
}

/** The point of a line nearest to another. */
function onLine(line: readonly Point[], [x, y]: Point): Point {
  const { segment, t } = nearestOnPolyline(line, x, y);
  return [lerp(line[segment][0], line[segment + 1][0], t), lerp(line[segment][1], line[segment + 1][1], t)];
}

/** How far a point on the left of the coast's direction of travel is off the shore; null on the land side. */
function coastSide(points: readonly Point[]): (x: number, y: number) => number | null {
  /** Unit normal to the left of segment i; y points south, so left of east is (0, -1). */
  const normals = points.slice(1).map(([x, y], i): Point => {
    const dx = x - points[i][0];
    const dy = y - points[i][1];
    const length = Math.sqrt(dx * dx + dy * dy);
    return length > 0 ? [dy / length, -dx / length] : [0, 0];
  });
  return (x, y) => {
    const hit = nearestOnPolyline(points, x, y);
    const i = hit.segment;
    let [nx, ny] = normals[i];
    // At a bend both segments are equally near, so their normals decide together which side this is.
    const next = hit.t === 1 ? normals[i + 1] : hit.t === 0 ? normals[i - 1] : undefined;
    if (next) {
      nx += next[0];
      ny += next[1];
    }
    // Any point of the segment's line will do for a point beside it; at an end it has to be that end.
    const from = points[hit.t === 1 ? i + 1 : i];
    return (x - from[0]) * nx + (y - from[1]) * ny > 0 ? hit.distance : null;
  };
}

/** Sinks the sea side of a coast. */
function coastProposal(side: (x: number, y: number) => number | null): Proposal {
  return (point, x, y) => {
    const off = side(x, y);
    if (off === null) return;
    point.height = lerp(point.height, Math.min(point.height, -WATER_DEPTH), smoothstep(0, SHORE, off));
  };
}

/** The shore of a recipe's sea: straight, a little uneven, `distance` from the middle toward `bearing`. */
function seaShore(seed: Seed, sea: NonNullable<TownLand["sea"]>): Point[] {
  const bearing = sea.bearing ?? randRange(seed, SEA_BEARING, 0, 0, 0, 2 * Math.PI);
  const distance = Math.max(SEA_LEAST, sea.distance ?? SEA_DISTANCE);
  const [ux, uy] = direction(bearing);
  if (sea.lake === "small") return lakeShore(seed, [ux, uy], distance);
  const points: Point[] = [];
  // Travelling (-uy, ux) puts the sea, which lies toward (ux, uy), on the left.
  for (let along = -SHORE_REACH; along <= SHORE_REACH; along += SHORE_STEP) {
    const off = distance + randRange(seed, SEA_SHORE, quantise(along), 0, -SHORE_WOBBLE, SHORE_WOBBLE);
    points.push([ux * off - uy * along, uy * off + ux * along]);
  }
  return points;
}

/** A small lake: a closed, uneven round whose near shore is `distance` out along `toward`, the water within it. */
function lakeShore(seed: Seed, [ux, uy]: Point, distance: number): Point[] {
  const points: Point[] = [];
  for (let i = 0; i < LAKE_POINTS; i++) {
    const [c, s] = direction((i / LAKE_POINTS) * 2 * Math.PI);
    const wobble = randRange(seed, SEA_SHORE, i, 1, -SHORE_WOBBLE, SHORE_WOBBLE);
    const along = (LAKE_LONG + wobble) * s;
    const out = distance + LAKE_DEEP - (LAKE_DEEP + wobble) * c;
    // Travelling on round keeps the water on the left, as the open shore does.
    points.push([ux * out - uy * along, uy * out + ux * along]);
  }
  return [...points, points[0]];
}

/**
 * The valley of mountain land, along the straight line from one end of the river to the other. The ends are the
 * site's river or the seed's, never a brushed one: a brush stroke must not move the mountains far from it.
 */
function valleyProposal(from: Point, to: Point): Proposal {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const length = Math.sqrt(dx * dx + dy * dy);
  return (point, x, y) => {
    const off =
      length > 0
        ? Math.abs((x - from[0]) * dy - (y - from[1]) * dx) / length
        : Math.sqrt((x - from[0]) * (x - from[0]) + (y - from[1]) * (y - from[1]));
    point.height += VALLEY_RISE * smoothstep(VALLEY_NEAR, VALLEY_FAR, off);
  };
}

/** Sinks the low ground of wet land toward mere, keeping clear of the town's heart. */
function wetProposal(wet: number, below: number, heart: Point): Proposal {
  return (point, x, y) => {
    const dx = x - heart[0];
    const dy = y - heart[1];
    const clearOfTown = smoothstep(DRY_HEART, DRY_HEART + MERE_FADE, Math.sqrt(dx * dx + dy * dy));
    const sunk = wet * clearOfTown * smoothstep(below, below - MERE_FALL, point.height);
    point.height = lerp(point.height, -WATER_DEPTH, sunk);
  };
}

/** What the recipe's land and the site's coast add to the noise, in that order: undefined when nothing. */
function landProposal(recipe: TownRecipe, coast: ((x: number, y: number) => number | null) | null): Proposal | undefined {
  const { seed, site, land } = recipe;
  const parts: Proposal[] = [];
  if (land?.form === "mountains") {
    const river = site?.rivers?.[0];
    const own = river ? null : seedRiver(seed).paths[0];
    parts.push(river ? valleyProposal(river.enter, river.leave) : valleyProposal(own![0], own![own!.length - 1]));
  }
  if (land?.wet !== undefined && land.wet > 0) {
    const market = recipe.pins.find((pin) => pin.kind === "market");
    const heart: Point = market ? [market.x, market.y] : [0, 0];
    parts.push(wetProposal(clamp(land.wet, 0, 1), FORMS[land.form ?? "lowland"].bias, heart));
  }
  // Last, so that the sea lies over whatever the land does there.
  if (coast) parts.push(coastProposal(coast));
  if (parts.length === 0) return undefined;
  return (point, x, y, lod) => {
    for (const part of parts) part(point, x, y, lod);
  };
}

/** The terrain of a recipe, and which of its river strokes came from where. */
export function townTerrain(recipe: TownRecipe): {
  terrain: Terrain;
  proposedIds: Set<string>;
  siteIds: Set<string>;
  /** The DM's river strokes that are never the main river. */
  brookIds: Set<string>;
  /** Whether a point lies on the sea side of the site's coast or the recipe's sea; null with neither. */
  seaward: ((x: number, y: number) => boolean) | null;
} {
  const { seed, site } = recipe;
  const brushed = recipe.strokes.filter((stroke) => stroke.kind === "river");
  const brookIds = new Set(brushed.filter((stroke) => !isMainRiver(stroke)).map((stroke) => stroke.id));
  const proposed: Stroke[] = [];
  const siteIds = new Set<string>();
  // A main river the DM painted is the town's river: it replaces the land's and the seed's alike.
  if (brushed.length === brookIds.size) {
    if (site?.rivers) {
      site.rivers.forEach((river, i) => {
        const main = site.rivers![0];
        // One that joins the first is handed the point the first passes by, which its drawn line only nears:
        // it ends on that line, so that its mouth lies wholly in the other's water.
        const joins = i > 0 && !river.via && main.via?.[0] === river.leave[0] && main.via[1] === river.leave[1];
        const stroke = siteRiver(seed, joins ? { ...river, leave: onLine(proposed[0].paths[0], river.leave) } : river, i);
        proposed.push(stroke);
        siteIds.add(stroke.id);
      });
    } else {
      proposed.push(seedRiver(seed));
    }
  }
  const proposedIds = new Set(proposed.map((stroke) => stroke.id));

  const pins: GroundPin[] = [];
  for (const { kind, x, y } of recipe.pins) {
    const radius = FOOTING[kind];
    if (radius !== undefined) pins.push({ x, y, radius });
  }

  // The land the site hands over outranks the recipe's own sea.
  const sea = recipe.land?.sea;
  const shore =
    site?.coast && site.coast.points.length > 1 ? site.coast.points : sea ? seaShore(seed, sea) : null;
  const coast = shore ? coastSide(shore) : null;

  const spec: TerrainSpec = {
    seed,
    profile: {
      top: 9,
      bottom: 0,
      ...FORMS[recipe.land?.form ?? "lowland"],
      gain: 0.5,
      waterDepth: WATER_DEPTH,
      rise: 14,
      // Scaled down: the kernel's neutral greenery is half woodland, and a town stands in open country.
      greenery: 0.7 * clamp(recipe.greenery, 0, 1),
    },
    proposed,
    strokes: recipe.strokes,
    pins,
  };
  const seaward = coast ? (x: number, y: number) => coast(x, y) !== null : null;
  return { terrain: compileTerrain(spec, landProposal(recipe, coast)), proposedIds, siteIds, brookIds, seaward };
}

/** The widest river on the sheet, judged where each passes closest to the middle. */
function widestCourse(courses: readonly Course[], bounds: Rect): Course | null {
  const onSheet = courses
    .filter((course) =>
      course.points.some(([x, y]) => x >= bounds.x0 && x <= bounds.x1 && y >= bounds.y0 && y <= bounds.y1),
    )
    .map((course) => {
      const hit = nearestOnPolyline(course.points, 0, 0);
      const i = hit.segment;
      const half = lerp(course.halfWidth[i], course.halfWidth[i + 1], hit.t);
      return { course, distance: hit.distance, half };
    });
  // A stroke painted over in places comes in pieces: only the piece nearest the middle stands for it.
  const pieces = new Map<string, (typeof onSheet)[number]>();
  for (const piece of onSheet) {
    const held = pieces.get(piece.course.strokeId);
    if (!held || piece.distance < held.distance) pieces.set(piece.course.strokeId, piece);
  }
  const ranked = [...pieces.values()].sort(
    (a, b) =>
      b.half - a.half || a.distance - b.distance || (a.course.strokeId < b.course.strokeId ? -1 : 1),
  );
  return ranked.length > 0 ? ranked[0].course : null;
}

export function makeGround(recipe: TownRecipe): Ground {
  const { terrain, proposedIds, siteIds, brookIds, seaward } = townTerrain(recipe);
  const bounds: Rect = { x0: -TOWN_HALF, y0: -TOWN_HALF, x1: TOWN_HALF, y1: TOWN_HALF };
  const window = terrain.window({ rect: bounds, lod: LOD, channels: ["height", "cover", "clear"] });
  const { step, ix0, iy0, cols, rows } = window;
  const { height, cover, clear } = window.channels;
  if (!height || !cover || !clear) throw new Error("The terrain window is missing a channel.");

  /** Bilinear between the window's nodes, held at its edge outside. */
  function read(values: ArrayLike<number>, x: number, y: number): number {
    const gx = clamp(x / step - ix0, 0, cols - 1);
    const gy = clamp(y / step - iy0, 0, rows - 1);
    const c = Math.min(cols - 2, Math.floor(gx));
    const r = Math.min(rows - 2, Math.floor(gy));
    const fx = gx - c;
    const at = r * cols + c;
    const north = lerp(values[at], values[at + 1], fx);
    const south = lerp(values[at + cols], values[at + cols + 1], fx);
    return lerp(north, south, gy - r);
  }

  const courses = terrain.courses;
  const painted = recipe.strokes.filter((stroke) => stroke.kind === "water");
  // Before anything reads the heights, so no puddle is drawn, measured to or built round.
  drainPuddles(window, courses, painted);
  const rivers = indexCourses(courses);

  /** Metres from each node to the nearest wet node that no river accounts for; null when there is none. */
  function stillWater(wetAt: Float32Array): Float64Array | null {
    const distance = new Float64Array(cols * rows).fill(Infinity);
    let any = false;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (wetAt[r * cols + c] >= 0) continue;
        if (rivers.nearest((ix0 + c) * step, (iy0 + r) * step).gap <= BANK_MARGIN) continue;
        distance[r * cols + c] = 0;
        any = true;
      }
    }
    if (!any) return null;
    const diagonal = step * Math.sqrt(2);
    // Two passes: from the north-west, then from the south-east.
    for (const way of [1, -1]) {
      for (let j = 0; j < rows; j++) {
        const r = way === 1 ? j : rows - 1 - j;
        for (let i = 0; i < cols; i++) {
          const c = way === 1 ? i : cols - 1 - i;
          const at = r * cols + c;
          let best = distance[at];
          if (i > 0) best = Math.min(best, distance[at - way] + step);
          if (j > 0) {
            const back = at - way * cols;
            best = Math.min(best, distance[back] + step);
            if (i > 0) best = Math.min(best, distance[back - way] + diagonal);
            if (i < cols - 1) best = Math.min(best, distance[back + way] + diagonal);
          }
          distance[at] = best;
        }
      }
    }
    return distance;
  }
  const still = stillWater(height);

  const mainCourse = widestCourse(
    courses.filter((course) => !brookIds.has(course.strokeId)),
    bounds,
  );
  // Every piece of the main river, not just the one nearest the middle: a hill or a pond that cuts the river in two
  // leaves the far piece where it was, and the far bank must stay the far bank beyond the cut. Seen from the
  // nearest piece alone, the near piece's end extends as a line across the whole sheet and flips `side` for every
  // field and wood a kilometre away (#1456).
  const mainLine = indexCourses(
    mainCourse
      ? courses
          .filter((course) => course.strokeId === mainCourse.strokeId)
          .map((course) => ({ ...course, halfWidth: course.points.map(() => 0) }))
      : [],
  );

  const woods = recipe.strokes.filter((stroke) => stroke.kind === "forest");
  const form = recipe.land?.form;
  const brushed = cliffFaceOf(terrain.cliffs);
  const nearPainted = (x: number, y: number) =>
    terrain.cliffs.some(({ points }) => nearestOnPolyline(points, x, y).distance < CRAG_APART);
  const hilly = form === "hills" || form === "mountains";
  const crags =
    hilly
      ? cragsOf(
          { cols, rows, step, ix0, iy0, height },
          (x, y) => nearPainted(x, y) || rivers.nearest(x, y).gap < CRAG_APART || (!!still && read(still, x, y) < CRAG_APART),
        )
      : [];
  const onCliff = crags.length ? cliffFaceOf([...terrain.cliffs, ...crags]) : brushed;

  /** Every second node, so 16 m, rounded; adding 0 turns -0 into 0, which JSON would not keep. */
  function grid(values: Float32Array, places: number): Grid {
    const out: number[] = [];
    const wide = Math.floor((cols - 1) / 2) + 1;
    const high = Math.floor((rows - 1) / 2) + 1;
    for (let r = 0; r < high; r++) {
      for (let c = 0; c < wide; c++) out.push(Math.round(values[2 * r * cols + 2 * c] * places) / places + 0);
    }
    return { x0: ix0 * step, y0: iy0 * step, step: 2 * step, cols: wide, rows: high, values: out };
  }

  return {
    bounds,
    height: (x, y) => read(height, x, y),
    cover: (x, y) => read(cover, x, y),
    clear: (x, y) => read(clear, x, y),
    brushedForest: (x, y) =>
      woods.some((stroke) => stroke.paths.some((path) => nearestOnPolyline(path, x, y).distance <= stroke.radius)),
    cliff: onCliff,
    crags,
    hilly,
    waterGap: (x, y) => Math.min(rivers.nearest(x, y).gap, still ? read(still, x, y) : Infinity),
    side: (x, y) => {
      const { a, b } = mainLine.nearest(x, y);
      if (!a || !b) return 1;
      return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) >= 0 ? 1 : -1;
    },
    mainCourse,
    water: waterBodies({ courses, window, bounds, proposedIds, siteIds, seaward, painted, inland: !recipe.site?.coast && recipe.land?.sea?.lake !== undefined }),
    heightGrid: grid(height, 10),
    coverGrid: grid(cover, 100),
  };
}
