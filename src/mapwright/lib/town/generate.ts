/*
 * The town generator (#1456, story 3): recipe in, the whole history of the town out. It never reads
 * recipe.population, so a town at 90 souls and the same town at 20,000 are one model; the population only
 * picks the moment that is drawn (view.ts). Pure and serialisable both ways, so it can run in a worker.
 *
 * Everything spatial is worked out in raw time first; the clock ranks the houses once, near the end, and every
 * other date follows from that. Locked blocks are laid over the finished town (locks.ts).
 */
import { HARBOUR_STAGES } from "@/mapwright/lib/town/harbour";
import { arterials, LOCK_ROAD } from "@/mapwright/lib/town/arterials";
import { holdDistricts } from "@/mapwright/lib/town/drawnDistricts";
import { isDrawnCorridor, layDrawnWalls } from "@/mapwright/lib/town/drawnWalls";
import { drawnRoads } from "@/mapwright/lib/town/drawnRoads";
import { lockBorn, strandedLocks } from "@/mapwright/lib/town/lockSite";
import { traceBlocks } from "@/mapwright/lib/town/blocks";
import { buildHouses } from "@/mapwright/lib/town/buildings";
import { weaveClaims, weaveOpenPlaces, weaveWalls } from "@/mapwright/lib/town/baselineWalls";
import { weaveWards } from "@/mapwright/lib/town/baselineWards";
import { clearSeam } from "@/mapwright/lib/town/seam";
import { baselineRecipe, plainClock, reachOf, weaveHouses, weaveRoads } from "@/mapwright/lib/town/baseline";
import { rankClock, type Clock } from "@/mapwright/lib/town/clock";
import { pointInRing, ringCentroid } from "@/mapwright/lib/town/geom";
import { gradeRoads } from "@/mapwright/lib/town/grading";
import { growthTeller, type GrowthTeller, type GrowthWatcher } from "@/mapwright/lib/town/growth";
import { makeGround } from "@/mapwright/lib/town/ground";
import { claimLandmarks, earliestBorn } from "@/mapwright/lib/town/landmarks";
import { holdClaims, layLocks, lockedNames, lockedThings, lockedTrees } from "@/mapwright/lib/town/locks";
import { makeLabels } from "@/mapwright/lib/town/names";
import { makeOutskirts } from "@/mapwright/lib/town/outskirts";
import { isHouseLock, placeHouses } from "@/mapwright/lib/town/pinnedHouses";
import { MAX_BORN, SOULS_PER_DWELLING, tune } from "@/mapwright/lib/town/params";
import { amongHouses, clearOfRuns } from "@/mapwright/lib/town/openPlaces";
import { dropHeldEchoes, markFronted } from "@/mapwright/lib/town/served";
import { makeSettlement } from "@/mapwright/lib/town/settlement";
import { resample } from "@/mapwright/lib/polyline";
import { DRY_GAP, lineClear, routeOnGround } from "@/mapwright/lib/town/routes";
import { makeFrame } from "@/mapwright/lib/town/site";
import type {
  Claims,
  Context,
  Corridor,
  Frame,
  Ground,
  LandContext,
  OpenPlace,
  RawBuilding,
  RawLot,
  RawRoad,
  Reserve,
  Settlement,
  ToBorn,
} from "@/mapwright/lib/town/stageTypes";
import { growStreets } from "@/mapwright/lib/town/streets";
import { contourWalls, gateWalls, outerRingRaw } from "@/mapwright/lib/town/walls";
import { assignWards } from "@/mapwright/lib/town/wards";
import {
  NEVER,
  type Building,
  type LandmarkStage,
  type Grid,
  type Lot,
  type Square,
  type TownModel,
  type TownRecipe,
  type Road,
  type TownLock,
  type Wall,
} from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

/** How far round a lot the paint counts the ground as built on. */
const REACHED = 30;
/** The road to a locked block is up a little before the block's first house. */
const LOCK_ROAD_LEAD = 0.02;
/** How far an open place stands off a wall's line. */
const WALL_CLEARANCE = 6;

/** Keys whose numbers are not metres: dates on the born clock, angles, a shade, and grids already tidied. */
const NOT_METRES = new Set(["born", "gone", "since", "dwellingBorn", "drawn", "fronted", "angle", "shade", "ground", "trees", "relief"]);

/** Every number inside a value, for the ones the rounding must leave alone. */
function numbersIn(value: unknown, into: Set<number>): Set<number> {
  if (typeof value === "number") into.add(value);
  else if (Array.isArray(value)) for (const entry of value) numbersIn(entry, into);
  else if (value !== null && typeof value === "object") for (const entry of Object.values(value)) numbersIn(entry, into);
  return into;
}

/**
 * A copy with every length rounded to a centimetre, which nobody can see on a map of a town and which takes
 * about a third off the model's size. Ids and structure are untouched, and a value already on a centimetre
 * stays where it is. A number the DM put there (a pin, a locked town) is not rounded either: those hold exactly.
 */
function toCentimetres<T>(value: T, keep: ReadonlySet<number>): T {
  if (typeof value === "number") return ((keep.has(value) ? value : Math.round(value * 100) / 100) + 0) as T;
  if (Array.isArray(value)) return value.map((entry) => toCentimetres(entry, keep)) as T;
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [name, entry] of Object.entries(value)) out[name] = NOT_METRES.has(name) ? entry : toCentimetres(entry, keep);
    return out as T;
  }
  return value;
}

/** `watch` is told what is made as it is made (growth.ts); the town is the same with or without it. */
export function generateTown(input: TownRecipe, watch?: GrowthWatcher): TownModel {
  const tell = watch && growthTeller(watch);
  const ground = makeGround(input);
  // The houses the DM pinned are locks of one house from here on, in the baseline's recipe as well as the town's.
  const { recipe, notes } = placeHouses(input, ground);
  const baseline = plainTown(recipe, tell);
  // A town with nothing painted or drawn is its own baseline: grown once, it serves the next painted run too (the DM
  // paints, then paints again, and the town beside the paint was not asked about).
  if (baseline === null && recipe.locks.every(isHouseLock)) {
    const made = grow(recipe, ground, null, [], tell);
    kept(recipe, () => made);
    const model = build(recipe, ground, null, [], made, tell);
    modelOf.set(made, model);
    return withNotes(model, notes);
  }
  return withNotes(townOn(recipe, ground, baseline, tell), notes);
}

/** The model with the notes of the pinned houses left out, and none of them when there are none. */
const withNotes = (model: TownModel, notes: TownModel["notes"]): TownModel => (notes.length === 0 ? model : { ...model, notes: [...model.notes, ...notes] });

/** The baselines' own towns, built when a painted run first asks for the wards they gave the ground beyond the paint. */
const modelOf = new WeakMap<Grown, TownModel>();
function baselineModel(grown: Grown): TownModel {
  let model = modelOf.get(grown);
  if (!model) modelOf.set(grown, (model = build(grown.recipe, grown.ground, null, grown.sited, grown)));
  return model;
}

/** The last baselines grown, by recipe without its population (which only picks the moment): grown towns are not edited. */
const BASELINES = 2;
const baselines = new Map<string, Grown>();

/** Every key sorted, so one recipe has one key however it was built. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).filter((k) => record[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(record[k])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** The baseline of a recipe grown already, or grown now by `make` and kept. */
function kept(plain: TownRecipe, make: () => Grown): Grown {
  const key = stable({ ...plain, population: 0 });
  const held = baselines.get(key);
  if (held) {
    baselines.delete(key);
    baselines.set(key, held);
    return held;
  }
  const grown = make();
  baselines.set(key, grown);
  while (baselines.size > BASELINES) baselines.delete(baselines.keys().next().value as string);
  return grown;
}

/** Everything the town grows from, up to the clock: what a painted run is held to outside the paint's reach. */
interface Grown {
  tuning: ReturnType<typeof tune>;
  frame: Frame;
  claims: Claims;
  great: ReturnType<typeof arterials>;
  settlement: Settlement;
  walls: Corridor[];
  streets: ReturnType<typeof growStreets>;
  houses: ReturnType<typeof buildHouses>;
  clock: Clock;
  /** The locks this town was sited round: a painted run is grown round the same ones. */
  sited: readonly TownLock[];
  /** Its shore was never built beside, so it was grown with its docks on the river. */
  inland: boolean;
  /** The ground this was grown on: the wards of a painted run are seeded from the baseline's, so far wards keep their kind. */
  ground: Ground;
  recipe: TownRecipe;
}

/** The town as if the brush had never touched it, grown whole; null when no stroke stays put (baseline.ts). */
function plainTown(recipe: TownRecipe, tell?: GrowthTeller): { grown: Grown; near: (p: Point) => boolean } | null {
  const plain = baselineRecipe(recipe);
  if (!plain) return null;
  const grown = kept(plain, () => {
    const ground = makeGround(plain);
    const first = grow(plain, ground, null, [], tell);
    // Grown as the same recipe without its strokes is: a lock the plain town leaves stranded is sited again here
    // too, so the baseline, which is the town outside the paint, serves the lock whatever the paint is.
    const stranded = plain.locks.every(isHouseLock) ? [] : strandedOf(plain.locks, build(plain, ground, null, [], first));
    return stranded.length === 0 ? first : grow(plain, ground, null, stranded);
  });
  return { grown, near: reachOf(recipe) };
}

// A pinned house is no block to be sited round: it stands where it is, alone if it must.
const strandedOf = (locks: TownRecipe["locks"], town: TownModel) =>
  strandedLocks({ locks: locks.filter((lock) => !isHouseLock(lock)), roads: town.roads, buildings: town.buildings, centre: town.centre });

function grow(
  recipe: TownRecipe,
  ground: Ground,
  baseline: { grown: Grown; near: (p: Point) => boolean } | null,
  sited: readonly TownLock[] = [],
  tell?: GrowthTeller,
  inland: boolean = baseline?.grown.inland ?? false,
): Grown {
  const keep = numbersIn([recipe.pins, recipe.locks], new Set());
  const tuning = tune(recipe);
  // The town's middle, its crossing and its banks are the baseline's: a stroke that cuts the main river or lowers the
  // ground by the crossing must not move the centre across the river and with it every ward and field (#1456).
  const frame = baseline ? baseline.grown.frame : makeFrame({ recipe, ground, tuning });
  // Rounded here, ahead of everything that is drawn from them: a lock holds the landmarks as the model gave
  // them, centimetres, so a landmark generated fresh must stand on the same ones for the streets to meet it alike.
  const claimed = toCentimetres(holdClaims(claimLandmarks({ recipe, ground, frame, inland }), recipe.locks, frame), keep);
  // A landmark beyond the paint is where the baseline put it, and the ones the paint covers are claimed again.
  const claims = baseline ? weaveClaims(baseline.grown.claims, claimed, baseline.near) : claimed;
  const land: LandContext = { recipe, tuning, ground, frame, claims };
  tell?.land(frame.centre, frame.crossing, ground.water);
  const first = arterials({ ...land, sited });
  const laid = baseline ? { ...first, roads: weaveRoads(baseline.grown.great.roads, first.roads, baseline.near, dryLine(ground)) } : first;
  // The DM's own roads and bridges join the great roads: streets meet them as they meet any road.
  const drawn = drawnRoads(recipe, ground, claims.landmarks);
  const great = {
    roads: [...laid.roads, ...drawn.roads],
    bridges: [...laid.bridges, ...drawn.bridges],
    notes: [...laid.notes, ...drawn.notes],
  };
  tell?.roads(great.roads);
  const settled = makeSettlement({ ...land, arterials: great.roads, sited });
  // The outer wall is sized for the town the plain ground holds, not for what a brush has taken from it.
  const settlement = baseline
    ? {
        ...settled,
        dwellingsBy: baseline.grown.settlement.dwellingsBy,
        openPlaces: weaveOpenPlaces(baseline.grown.settlement.openPlaces, settled.openPlaces, baseline.near),
        // The suburbs the wards are seeded from stand where the baseline put them beyond the paint.
        nuclei: [...baseline.grown.settlement.nuclei.filter((n) => !baseline.near([n.x, n.y])), ...settled.nuclei.filter((n) => baseline.near([n.x, n.y]))],
      }
    : settled;
  const generated = contourWalls({
    seed: recipe.seed,
    tuning,
    ground,
    frame,
    settlement,
    keepOut: wallKeepOut(claims, recipe.locks),
    pins: recipe.pins,
  });
  // The generated rings are woven onto the baseline first, and the DM's walls are laid on what is left: a drawn wall
  // cuts the ring where it stands and moves nothing else of it.
  const walls = layDrawnWalls(baseline ? weaveWalls(baseline.grown.walls, generated, baseline.near) : generated, recipe.drawn?.walls ?? []);
  const context: Context = { ...land, settlement, walls };

  const grownStreets = growStreets({ ctx: context, arterials: great.roads });
  const streets = baseline
    ? { ...grownStreets, roads: weaveRoads(baseline.grown.streets.roads, grownStreets.roads, baseline.near, dryLine(ground)) }
    : grownStreets;
  tell?.lanes(streets.roads);
  const built = buildHouses({ ctx: context, roads: streets.roads });
  if (!baseline) {
    const houses = built;
    const clock = rankClock(houses.buildings.map((b) => ({ id: b.id, raw: b.born })));
    // A port nobody builds beside is no port: the town is grown again with its docks on the river. A shore first
    // settled past born 1 (20,000 souls) counts as never, or a great city would stand with no docks at all. A painted
    // run keeps its baseline's answer.
    const port = claims.landmarks.find((mark) => mark.pin === null && mark.stages.some((s) => isHarbourForm(s.form)));
    if (port && !inland && firstBeside(port.at, houses.buildings, clock.bornOf) > PORT_PEOPLED_BY) {
      return grow(recipe, ground, baseline, sited, tell, true);
    }
    tell?.village(houses.buildings, clock.bornOf);
    return { tuning, frame, claims, great, settlement, walls, streets, houses, clock, sited, inland, ground, recipe };
  }
  const woven = clearSeam(weaveHouses(baseline.grown.houses, built, baseline.near), streets.roads);
  const houses = { lots: woven.lots, buildings: woven.buildings };
  const clock = plainClock(baseline.grown.clock, houses.buildings, woven.fromPainted);
  return { tuning, frame, claims, great, settlement, walls, streets, houses, clock, sited, inland, ground, recipe };
}

/** The way from one end of a patch of paint to the other: straight if it is dry, else routed round. */
const dryLine = (ground: Ground) => (a: Point, b: Point): Point[] | null => {
  // Brushed forest is no way through either: a street is not laid across a patch the paint has made a wood.
  if (lineClear([a, b], (x, y) => ground.waterGap(x, y) >= DRY_GAP && !ground.cliff(x, y) && !ground.brushedForest(x, y))) return [];
  const path = routeOnGround({ ground, from: a, to: b, lod: 3, blocked: (x, y) => ground.brushedForest(x, y) });
  return path && path.length > 2 ? resample(path, 14).slice(1, -1) : path ? [] : null;
};

/** The generator on ground already made: tests give it a flat one. */
export function townOnGround(input: TownRecipe, ground: Ground, baseline: { grown: Grown; near: (p: Point) => boolean } | null = null): TownModel {
  const { recipe, notes } = placeHouses(input, ground);
  return withNotes(townOn(recipe, ground, baseline), notes);
}

function townOn(recipe: TownRecipe, ground: Ground, baseline: { grown: Grown; near: (p: Point) => boolean } | null, tell?: GrowthTeller): TownModel {
  // A painted run is sited round the locks its baseline was, or the town beside the lock would differ from it.
  const held = baseline?.grown.sited ?? [];
  const first = build(recipe, ground, baseline, held, undefined, tell);
  // A lock holds where it was whatever this town's site is, so a lock left alone in the fields is not a town with
  // a lock in it: the town is grown again with its centre's roads and its growth reaching the block.
  const stranded = strandedOf(recipe.locks, first);
  const more = stranded.filter((lock) => !held.some((h) => h.id === lock.id));
  return more.length === 0 ? first : build(recipe, ground, baseline, [...held, ...more]);
}

function build(
  recipe: TownRecipe,
  ground: Ground,
  baseline: { grown: Grown; near: (p: Point) => boolean } | null,
  sited: readonly TownLock[],
  given?: Grown,
  tell?: GrowthTeller,
): TownModel {
  const made = given ?? grow(recipe, ground, baseline, sited, tell);
  const keep = numbersIn([recipe.pins, recipe.locks], new Set());
  const { tuning, frame, claims, great, settlement, walls, streets, houses, clock } = made;
  const { toBorn } = clock;
  const grownHouses = dated(houses.lots, houses.buildings, clock.bornOf, toBorn);
  const { walls: gated, notes: gateNotes } = gateWalls({
    corridors: datedOuterRing(walls, settlement, tuning.wallBorn[2], toBorn),
    roads: streets.roads,
    pins: recipe.pins,
  });

  const graded = laterForLocks(gradeRoads({ roads: streets.roads, toBorn, frame }), recipe.locks);
  const marks = claims.landmarks.flatMap((mark) => {
    const stages = mark.stages.map((s, i) => {
      // A pinned one stands from the founding in its first form, whatever the size.
      const born = mark.pin !== null && i === 0 ? 0 : Math.max(toBorn(s.born), earliestBorn(s.form));
      return { ...s, born, parts: s.parts.map((part) => ({ ...part, born })) };
    });
    if (mark.pin !== null || !stages.some((s) => isHarbourForm(s.form))) return [{ ...mark, stages }];
    const beside = firstBeside(mark.at, grownHouses.buildings);
    const built = peopled(stages, beside, ground.side(mark.at[0], mark.at[1]) === frame.side);
    return built.length === 0 ? [] : [{ ...mark, stages: built }];
  });
  const squares = [
    {
      ...claims.square,
      stages: claims.square.stages.map((s) => ({ ...s, born: Math.max(toBorn(s.born), earliestBorn(s.kind)) })),
    },
    // A small open place stands only among houses, so none is drawn bare in a field.
    ...amongHouses(
      openSquares(settlement.openPlaces, ground, gated.flatMap((wall) => wall.runs), recipe.locks, toBorn),
      grownHouses.buildings.filter((b) => b.use !== "farm").map((b) => ({ at: ringCentroid(b.parts[0].ring), born: b.born })),
    ),
  ];
  const crossings = great.bridges.map((bridge) => ({
    ...bridge,
    stages: bridge.stages.map((s) => ({ ...s, born: toBorn(s.born) })),
  }));
  const { town, notes: lockNotes } = layLocks({
    locks: recipe.locks,
    ground,
    // Rounded before the locks are laid over it: a lock was taken from a rounded model, and must meet the
    // town it is laid on as it met it then, not 5 mm off.
    town: toCentimetres(
      {
        roads: graded,
        bridges: crossings,
        lots: grownHouses.lots,
        buildings: grownHouses.buildings,
        landmarks: marks,
        squares,
        walls: gated.map((wall): Wall => ({ ...wall, id: `w${wall.ring}` })),
      },
      keep,
    ),
  });
  const { roads, bridges, buildings, landmarks, walls: townWalls } = town;
  // The souls are those of the houses that stand, locked ones included.
  const dwellingBorn = buildings.map((b) => b.born).sort((a, b) => a - b);

  const laidWards = assignWards({
    seed: recipe.seed,
    frame,
    // Seeded from the baseline's ground: a pond or a hill must not turn a slum seed 200 m off into a district of another kind.
    ground: baseline ? baseline.grown.ground : ground,
    landmarks,
    walls: townWalls,
    lots: town.lots,
    blocks: traceBlocks(roads),
    lockRings: recipe.locks.map((lock) => lock.ring),
    nuclei: settlement.nuclei,
  });
  const { wards, lots, blocks } = holdDistricts(
    baseline ? weaveWards(baselineModel(baseline.grown), laidWards, baseline.near) : laidWards,
    recipe.drawn?.districts ?? [],
  );

  tell?.town(buildings, townWalls);
  const outskirts = makeOutskirts({
    seed: recipe.seed,
    tuning,
    ground,
    frame,
    // The country is tilled and planted by the time the town arrives, and that is the baseline's beyond the paint.
    settlement: baseline ? { ...settlement, raw: (x, y) => (baseline.near([x, y]) ? settlement.raw(x, y) : baseline.grown.settlement.raw(x, y)) } : settlement,
    claims,
    roads: streets.roads,
    buildings: houses.buildings,
    lots: houses.lots,
    kept: {
      buildings: recipe.locks.flatMap((lock) => lock.buildings),
      lots: recipe.locks.flatMap((lock) => lock.lots),
    },
    toBorn,
  });

  const labels = makeLabels({
    seed: recipe.seed,
    siteName: recipe.site?.name,
    siteRivers: recipe.site?.rivers,
    overrides: recipe.names,
    locked: lockedNames(recipe.locks),
    centre: frame.centre,
    crossing: frame.crossing,
    roads,
    stems: stemsOf(streets.roads),
    landmarks,
    squares: town.squares,
    mainSquare: claims.square.id,
    walls: townWalls,
    wards,
    water: ground.water,
    lots,
    districts: recipe.drawn?.districts,
  });

  const model: TownModel = {
    metresPerUnit: 1,
    bounds: ground.bounds,
    centre: frame.centre,
    crossing: frame.crossing,
    dwellingBorn,
    capacity: Math.round(dwellingBorn.length * SOULS_PER_DWELLING),
    roads,
    bridges,
    blocks,
    lots,
    buildings,
    landmarks,
    squares: town.squares,
    walls: townWalls,
    wards,
    water: ground.water,
    outskirts: { ...outskirts, trees: lockedTrees(outskirts.trees, recipe.locks) },
    hilly: ground.hilly,
    crags: ground.crags.map(({ strokeId, points }) => ({ strokeId, points: [...points] })),
    ground: {
      reach: reachGrid(ground.heightGrid, lots),
      height: ground.heightGrid,
      cover: ground.coverGrid,
    },
    labels,
    notes: [...claims.notes, ...great.notes, ...streets.notes, ...gateNotes, ...lockNotes],
  };
  const rounded = toCentimetres(model, keep);
  markFronted(rounded, recipe.pins);
  dropHeldEchoes(rounded);
  return rounded;
}

/**
 * The outer ring is raised when the town has in fact filled the ground it goes round, which the clock knows
 * better than the estimate that drew it. A date too late to draw stays as fortification set it.
 */
export function datedOuterRing(walls: Corridor[], settlement: Settlement, target: number | null, toBorn: ToBorn): Corridor[] {
  if (target === null) return walls;
  const born = toBorn(outerRingRaw(settlement, target));
  if (born >= NEVER || born > MAX_BORN - 0.03) return walls;
  // A drawn stretch stands as late as the ring it is part of.
  return walls.map((wall) => (wall.ring === 2 || (isDrawnCorridor(wall) && wall.follows === 2) ? { ...wall, born } : wall));
}

/**
 * The great road to a locked block is no older than the block: a road that led to nothing at a hamlet's size
 * would say there was something out there.
 */
function laterForLocks(roads: Road[], locks: TownRecipe["locks"]): Road[] {
  if (locks.length === 0) return roads;
  return roads.map((road) => {
    if (!road.id.startsWith(LOCK_ROAD)) return road;
    const end = road.points[road.points.length - 1];
    const lock = locks.find((l) => l.roads.some((r) => r.points.some((p) => Math.abs(p[0] - end[0]) < 0.01 && Math.abs(p[1] - end[1]) < 0.01)));
    const born = lock ? lockBorn(lock) : null;
    if (born === null) return road;
    const from = born - LOCK_ROAD_LEAD;
    const since = road.since.map((column) => column.map((when) => (when < NEVER ? Math.max(when, from) : when)));
    return { ...road, since: since as Road["since"] };
  });
}

/** The ground a wall runs round: every landmark's claim and every locked house or landmark. */
function wallKeepOut(claims: Claims, locks: TownRecipe["locks"]): Reserve[] {
  const { rings, discs } = lockedThings(locks);
  return [
    ...claims.reserves,
    ...claims.landmarks.map((m): Reserve => ({ x: m.at[0], y: m.at[1], r: m.radius })),
    ...discs,
    ...rings.map((ring): Reserve => {
      const [x, y] = ringCentroid(ring);
      return { x, y, r: Math.max(...ring.map(([px, py]) => Math.sqrt((px - x) * (px - x) + (py - y) * (py - y)))) };
    }),
  ];
}

/**
 * The open places as squares: none on ground brushed empty, none that a wall or a locked house stands on, none
 * the town never reaches.
 */
function openSquares(
  places: readonly OpenPlace[],
  ground: Ground,
  runs: readonly Point[][],
  locks: TownRecipe["locks"],
  toBorn: ToBorn,
): Square[] {
  const locked = locks.flatMap((lock) => lock.buildings.flatMap((b) => b.parts.flatMap((part) => part.ring)));
  // One a lock holds is replaced by the lock's own copy where it stands (locks.ts), house or no house.
  const held = new Set(locks.flatMap((lock) => lock.squares.map((square) => square.id)));
  return clearOfRuns(places, runs, WALL_CLEARANCE)
    // The middle and every corner, asked exactly: the settlement's 20 m grid steps over a small brush dab.
    .filter(({ x, y, square }) => [[x, y], ...square.stages[0].ring].every(([px, py]) => ground.clear(px, py) <= 0.5))
    .filter(({ square }) => held.has(square.id) || !locked.some(([x, y]) => pointInRing(square.stages[0].ring, x, y)))
    .flatMap(({ square }) => {
      const stages = square.stages.map((s) => ({ ...s, born: toBorn(s.born) })).filter((s) => s.born <= MAX_BORN);
      return stages.length ? [{ ...square, stages }] : [];
    });
}

/** The born time by which a port's shore must have a house, or the town is no port. */
const PORT_PEOPLED_BY = 1;
/** Metres within which a house makes a harbour somebody's. */
const HARBOUR_REACH = 150;

const isHarbourForm = (form: LandmarkStage["form"]): boolean => HARBOUR_STAGES.some(([name]) => name === form);

/** The born time of the first house beside a place, `NEVER` when none is; `bornOf` for houses not yet on the clock. */
function firstBeside(at: Point, buildings: readonly { id: string; born: number; parts: readonly { ring: Point[] }[] }[], bornOf?: ReadonlyMap<string, number>): number {
  let first = NEVER;
  for (const building of buildings) {
    const [x, y] = ringCentroid(building.parts[0].ring);
    if ((x - at[0]) * (x - at[0]) + (y - at[1]) * (y - at[1]) > HARBOUR_REACH * HARBOUR_REACH) continue;
    first = Math.min(first, bornOf ? (bornOf.get(building.id) ?? NEVER) : building.born);
  }
  return first;
}

/**
 * A harbour needs people: no stage is drawn before a house stands beside it. A landing is a village's, so there is none
 * at all across the river from the market, or where no house comes before the town has its quay.
 */
function peopled(stages: readonly LandmarkStage[], beside: number, homeBank: boolean): LandmarkStage[] {
  return stages.flatMap((stage) => {
    const born = Math.max(stage.born, beside);
    if (born >= NEVER) return [];
    if (stage.form === "landing" && (!homeBank || born >= earliestBorn("quay"))) return [];
    return [{ ...stage, born, parts: stage.parts.map((part) => ({ ...part, born })) }];
  });
}

/** Houses and their lots on the born clock. A house the town never grows big enough for is left out. */
function dated(
  lots: readonly RawLot[],
  buildings: readonly RawBuilding[],
  bornOf: ReadonlyMap<string, number>,
  toBorn: ToBorn,
): { lots: Lot[]; buildings: Building[] } {
  const bornOfLot = new Map<string, number>();
  const builtBuildings: Building[] = [];
  for (const building of buildings) {
    const born = bornOf.get(building.id) ?? NEVER;
    if (born >= NEVER) continue;
    bornOfLot.set(building.lot, born);
    builtBuildings.push({
      ...building,
      born,
      // A wing comes after its house, never before it.
      parts: building.parts.map((part, i) => ({ ...part, born: i === 0 ? born : Math.max(born, toBorn(part.born)) })),
    });
  }
  const builtLots: Lot[] = [];
  for (const lot of lots) {
    const born = bornOfLot.get(lot.id);
    if (born === undefined) continue;
    // A garden comes with its house: its own raw delay would put it several houses later on the born clock.
    const garden = lot.garden && { ring: lot.garden.ring, born };
    builtLots.push({ ...lot, born, garden });
  }
  return { lots: builtLots, buildings: builtBuildings };
}

function stemsOf(roads: readonly RawRoad[]): Map<string, string | null> {
  const stems = new Map<string, string | null>();
  for (const road of roads) {
    if (stems.get(road.way) == null) stems.set(road.way, road.stem);
  }
  return stems;
}

function reachGrid(like: Grid, lots: readonly Lot[]): Grid {
  const { x0, y0, step, cols, rows } = like;
  const values: number[] = Array.from({ length: cols * rows }, () => NEVER);
  const reach = Math.ceil(REACHED / step);
  for (const lot of lots) {
    const [x, y] = ringCentroid(lot.ring);
    const column = Math.round((x - x0) / step);
    const row = Math.round((y - y0) / step);
    for (let r = Math.max(0, row - reach); r <= Math.min(rows - 1, row + reach); r++) {
      for (let c = Math.max(0, column - reach); c <= Math.min(cols - 1, column + reach); c++) {
        const dx = x0 + c * step - x;
        const dy = y0 + r * step - y;
        if (dx * dx + dy * dy > REACHED * REACHED) continue;
        values[r * cols + c] = Math.min(values[r * cols + c], lot.born);
      }
    }
  }
  return { x0, y0, step, cols, rows, values };
}
