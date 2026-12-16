/*
 * The lettering of a town (#1456). Every id is keyed by a way or a position and every pick by seed and position,
 * so a name stays put when a slider moves and the order of the input arrays never shows. All `born` in here is
 * on the population clock.
 */
import { rand01, randInt, stage, type StageKey } from "@/mapwright/lib/hash";
import { arcLengths } from "@/mapwright/lib/polyline";
import { DEDICATIONS, GUILDS, RIVERS, TOWN_FIRST, TOWN_LAST, TRADES, WARD_NAMES } from "@/mapwright/lib/town/nameParts";
import { idAt, quantise } from "@/mapwright/lib/town/params";
import type { Label, Landmark, Road, Square, Wall, Ward, WaterBody } from "@/mapwright/public/town";
import type { Point, Seed } from "@/mapwright/public/types";

const ST_TOWN = stage("town.names.town");
const ST_RIVER = stage("town.names.river");
const ST_STREET = stage("town.names.street");
const ST_TEMPLE = stage("town.names.temple");
const ST_GUILD = stage("town.names.guildhall");
const ST_MILL = stage("town.names.mill");
const ST_WARD = stage("town.names.ward");

/** By road class: what a way is called once it has grown that far. */
const SUFFIXES = ["Track", "Lane", "Street", "Way"] as const;
/** Names the roads out of a crossing carry; kept even when another way has one too. */
const FIXED_STEMS = new Set(["Bridge", "High"]);
/** A way shorter than this, with no name of its own, gets no lettering. */
const NAMED_LENGTH = 140;
const BRIDGEFOOT_BEYOND = 60;
const BRIDGEFOOT_BORN = 0.7;

function pick<T>(list: readonly T[], seed: Seed, st: StageKey, at: Point, extra = 0): T {
  return list[randInt(seed, st, quantise(at[0]), quantise(at[1]), list.length, extra)];
}

function byText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function mean(points: readonly Point[]): Point {
  let x = 0;
  let y = 0;
  for (const p of points) {
    x += p[0];
    y += p[1];
  }
  return [x / points.length, y / points.length];
}

function label(
  id: string,
  kind: Label["kind"],
  priority: number,
  texts: Label["texts"],
  at: Point | null,
  along: Point[] | null = null,
): Label {
  return { id, kind, priority, texts, at: at && [at[0], at[1]], along: along && along.map(([x, y]): Point => [x, y]) };
}

interface Way {
  id: string;
  /** The longest road of the way, the lower id on a tie. */
  main: Road;
  length: number;
  /** When the way first reached each class; only the classes it ever reaches. */
  reached: { born: number; highest: number }[];
}

function lengthOf(road: Road): number {
  const lengths = arcLengths(road.points);
  return lengths.length > 0 ? lengths[lengths.length - 1] : 0;
}

/** The ways that ever exist, oldest first, then by id. */
function waysOf(roads: readonly Road[]): Way[] {
  const grouped = new Map<string, Road[]>();
  for (const road of roads) {
    const group = grouped.get(road.way);
    if (group) group.push(road);
    else grouped.set(road.way, [road]);
  }
  const ways: Way[] = [];
  for (const [id, group] of grouped) {
    group.sort((a, b) => byText(a.id, b.id));
    let main = group[0];
    let longest = lengthOf(main);
    let length = 0;
    for (const road of group) {
      const own = lengthOf(road);
      length += own;
      if (own > longest) {
        main = road;
        longest = own;
      }
    }
    const reached: Way["reached"] = [];
    for (let c = 0; c < SUFFIXES.length; c++) {
      let born = Infinity;
      // Above 1 never happens (NEVER).
      for (const road of group) for (const v of road.since[c]) if (v <= 1) born = Math.min(born, v);
      if (born === Infinity) continue;
      // A way that jumps straight to a higher class was never the lower one.
      if (reached.length > 0 && reached[reached.length - 1].born === born) reached.pop();
      reached.push({ born, highest: c });
    }
    if (reached.length > 0) ways.push({ id, main, length, reached });
  }
  return ways.sort((a, b) => a.reached[0].born - b.reached[0].born || byText(a.id, b.id));
}

/** A trade word no earlier way took. `taken` says the given stem is already in use. */
function freshStem(seed: Seed, at: Point, used: ReadonlySet<string>, taken: boolean): string {
  let extra = taken ? 1 : 0;
  let stem: string = pick(TRADES, seed, ST_STREET, at, extra);
  // Bounded: a town with more ways than words has to repeat one.
  while (used.has(stem) && extra < TRADES.length * 4) stem = pick(TRADES, seed, ST_STREET, at, ++extra);
  return stem;
}

function streetLabels(seed: Seed, roads: readonly Road[], stems: ReadonlyMap<string, string | null>): Label[] {
  const used = new Set<string>();
  const out: Label[] = [];
  for (const way of waysOf(roads)) {
    const given = stems.get(way.id) ?? null;
    if (given === null && way.length < NAMED_LENGTH) continue;
    const at = way.main.points[0];
    let stem: string;
    if (given !== null && (FIXED_STEMS.has(given) || !used.has(given))) stem = given;
    else stem = freshStem(seed, at, used, given !== null);
    used.add(stem);
    const texts = way.reached.map(({ born, highest }) => ({ born, text: `${stem} ${SUFFIXES[highest]}` }));
    const highest = way.reached[way.reached.length - 1].highest;
    out.push(label(`street:${way.id}`, "street", 40 + 5 * highest, texts, null, way.main.points));
  }
  return out;
}

function waterLabels(seed: Seed, water: readonly WaterBody[], riverName: string | undefined): Label[] {
  const rivers = water.flatMap((body) => {
    if (body.kind !== "river" || !body.course || body.course.points.length === 0) return [];
    const { points, halfWidth } = body.course;
    return [{ id: idAt("water:", points[0][0], points[0][1]), points, width: Math.max(...halfWidth) }];
  });
  // The site's river name belongs to the widest river only.
  rivers.sort((a, b) => b.width - a.width || byText(a.id, b.id));
  return rivers.map((river, rank) => {
    const text =
      rank === 0 && riverName !== undefined ? riverName : `River ${pick(RIVERS, seed, ST_RIVER, river.points[0])}`;
    return label(river.id, "water", 80, [{ born: 0, text }], null, river.points);
  });
}

function landmarkText(seed: Seed, landmark: Landmark, form: string): string {
  const { at } = landmark;
  switch (landmark.kind) {
    case "temple":
      return `${form === "shrine" ? "Shrine" : "Temple"} of ${pick(DEDICATIONS, seed, ST_TEMPLE, at)}`;
    case "keep":
      return form === "motte" ? "The Motte" : "The Keep";
    case "mill":
      return `${pick(TOWN_FIRST, seed, ST_MILL, at)} Mill`;
    case "hall":
      return "Market Hall";
    case "guildhall":
      return `${pick(GUILDS, seed, ST_GUILD, at)} Guildhall`;
    case "docks":
      return "The Quays";
    case "well":
      return "The Well";
  }
}

function landmarkLabels(seed: Seed, landmarks: readonly Landmark[]): Label[] {
  return landmarks.flatMap((landmark) => {
    const texts = landmark.stages
      .filter((s) => s.born <= 1)
      .sort((a, b) => a.born - b.born)
      .map((s) => ({ born: s.born, text: landmarkText(seed, landmark, s.form) }));
    if (texts.length === 0) return [];
    const id = idAt(`landmark:${landmark.kind}:`, landmark.at[0], landmark.at[1]);
    return [label(id, "landmark", 60, texts, landmark.at)];
  });
}

function squareLabels(squares: readonly Square[]): Label[] {
  return squares.flatMap((square) => {
    const stages = square.stages.filter((s) => s.born <= 1 && s.ring.length > 0).sort((a, b) => a.born - b.born);
    if (stages.length === 0) return [];
    const at = mean(stages[0].ring);
    const texts = stages.map((s) => ({ born: s.born, text: s.kind === "green" ? "The Green" : "Market" }));
    return [label(idAt("square:", at[0], at[1]), "square", 55, texts, at)];
  });
}

function districtLabels(
  seed: Seed,
  centre: Point,
  crossing: Point | null,
  walls: readonly Wall[],
  wards: readonly Ward[],
): Label[] {
  const out: Label[] = [];
  const add = (id: string, born: number, text: string, at: Point) => {
    if (born <= 1) out.push(label(id, "district", 30, [{ born, text }], at));
  };

  const innermost = Math.min(...walls.map((w) => w.ring));
  const old = walls.filter((w) => w.ring === innermost).sort((a, b) => byText(a.id, b.id));
  const points = old.flatMap((w) => w.runs.flat());
  if (points.length > 0) add("district:old-town", Math.min(...old.map((w) => w.born)), "Old Town", mean(points));

  if (crossing) {
    const dx = crossing[0] - centre[0];
    const dy = crossing[1] - centre[1];
    const length = Math.sqrt(dx * dx + dy * dy);
    // A centre on the crossing has no far side; dividing by 0 would put NaN in the model.
    if (length > 0) {
      const k = BRIDGEFOOT_BEYOND / length;
      add("district:bridgefoot", BRIDGEFOOT_BORN, "Bridgefoot", [crossing[0] + dx * k, crossing[1] + dy * k]);
    }
  }

  for (const ward of wards) {
    if (ward.kind === "market" || ward.kind === "residential") continue;
    const id = idAt(`district:${ward.kind}:`, ward.seed[0], ward.seed[1]);
    add(id, ward.born, pick<string>(WARD_NAMES[ward.kind], seed, ST_WARD, ward.seed), ward.seed);
  }
  return out;
}

/** A town name keyed by the seed alone, so it holds when the centre moves. */
function townName(seed: Seed): string {
  const first = TOWN_FIRST[Math.floor(rand01(seed, ST_TOWN, 0, 0) * TOWN_FIRST.length)];
  return first + TOWN_LAST[Math.floor(rand01(seed, ST_TOWN, 0, 0, 1) * TOWN_LAST.length)];
}

export function makeLabels(input: {
  seed: Seed;
  siteName?: string;
  riverName?: string;
  overrides?: Record<string, string>;
  centre: Point;
  crossing: Point | null;
  roads: readonly Road[];
  stems: ReadonlyMap<string, string | null>;
  landmarks: readonly Landmark[];
  squares: readonly Square[];
  walls: readonly Wall[];
  wards: readonly Ward[];
  water: readonly WaterBody[];
}): Label[] {
  const { seed, overrides } = input;
  const name = input.siteName ?? townName(seed);
  const labels = [
    label("town", "town", 100, [{ born: 0, text: name }], input.centre),
    ...waterLabels(seed, input.water, input.riverName),
    ...streetLabels(seed, input.roads, input.stems),
    ...landmarkLabels(seed, input.landmarks),
    ...squareLabels(input.squares),
    ...districtLabels(seed, input.centre, input.crossing, input.walls, input.wards),
  ];
  if (overrides) {
    for (const entry of labels) {
      if (!Object.hasOwn(overrides, entry.id)) continue;
      const own = overrides[entry.id];
      entry.texts = entry.texts.map(({ born }) => ({ born, text: own }));
    }
  }
  return labels.sort((a, b) => byText(a.id, b.id));
}
