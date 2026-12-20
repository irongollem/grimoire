/*
 * The ground the landmarks claim before any street is laid (#1456): the plaza and its square, then temple,
 * keep, mill, well, hall, guildhall and docks. A pin of a kind stands exactly where the DM put it and replaces
 * the generated one; generated ones give way to every pin and to each other. Nothing is claimed where the DM
 * brushed "nothing here". A generated draw is keyed by a position or a fixed salt, so moving a pin changes
 * another landmark only when that one has to get out of its way. A pinned one is keyed by its pin and never by
 * the seed, so it holds when the map is redrawn.
 */
import { harbourSite } from "@/mapwright/lib/town/harbour";
import { rand01, randRange, stage } from "@/mapwright/lib/hash";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { cliffEdges } from "@/mapwright/lib/strokes";
import { boxCorners } from "@/mapwright/lib/town/geom";
import { LANDMARK_RADIUS, landmarkStage } from "@/mapwright/lib/town/landmarkPlans";
import { bornForPopulation, idAt, quantise } from "@/mapwright/lib/town/params";
import type { Claims, Frame, Ground, Plaza, RawLandmark, Reserve } from "@/mapwright/lib/town/stageTypes";
import { angleOf, direction } from "@/mapwright/lib/trig";
import type { LandmarkKind, Square, TownNote, TownPinKind, TownRecipe } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const ANGLE = stage("town.landmarkAngle");
const TEMPLE = stage("town.temple");
const KEEP = stage("town.keep");
const WELL = stage("town.well");
const HALL = stage("town.hall");
const GUILDHALL = stage("town.guildhall");
const GREEN = stage("town.green");

const PLAZA_HALF_WIDTH = 27;
const PLAZA_HALF_DEPTH = 19;
const PLACE_RADIUS = 12;
/** More "nothing here" than this and nothing is built, as for the houses and streets. */
const CLEARED = 0.5;
/** How far from a river the DM drew a pinned mill or docks still turns its water side to it. */
const PIN_WATER_REACH = 40;
/** Fractions of a half side, to feel the whole plaza for brushed ground. */
const SPAN = [-1, -0.5, 0, 0.5, 1] as const;
const TURN = 2 * Math.PI;
/** Metres from the centre a keep may stand at on a painted cliff's crest, as for its ring of candidates. */
const CREST_NEAR = 190;
const CREST_FAR = 280;
/** Metres back from the crest, on the high side, that the keep's centre is tried at: clear of the face and its lip. */
const CREST_BACKS = [28, 34] as const;
const CREST_BACK = 20;
/**
 * Metres: the part of the keep (the donjon and its range) that may not touch bare ground. A painted cliff clears the
 * ground round its face and lip, so the keep's whole 50 m disc, curtain wall and all, could never sit within reach
 * of one; its wall may spill over the lip, its buildings may not stand on the face.
 */
const CREST_BODY = 20;

/** A green is a ring of this many corners, each this share of the way out to the market's edge. */
const GREEN_CORNERS = 9;
const GREEN_REACH = [0.45, 0.7] as const;

/** What a village is not big enough for, however soon its ground is reached. */
const TOWN_BORN = bornForPopulation(1000);
const TOWN_FORMS: ReadonlySet<string> = new Set(["keep", "hall", "guildhall", "docks", "quay", "market"]);
/** A mole and several piers are a city's. */
const CITY_BORN = bornForPopulation(5000);

/** The earliest born date a form of a landmark or a square may take. */
export function earliestBorn(form: string): number {
  if (form === "harbour") return CITY_BORN;
  return TOWN_FORMS.has(form) ? TOWN_BORN : 0;
}

/** Each landmark's forms in order, with the raw time of each. */
const STAGES: Record<LandmarkKind, readonly (readonly [form: string, raw: number])[]> = {
  temple: [
    ["shrine", 0.03],
    ["temple", 0.3],
  ],
  keep: [
    ["motte", 0.3],
    ["keep", 0.45],
  ],
  mill: [["mill", 0.05]],
  well: [["well", 0]],
  hall: [["hall", 0.5]],
  guildhall: [["guildhall", 0.62]],
  docks: [["docks", 0.42]],
};

function isLandmark(kind: TownPinKind): kind is LandmarkKind {
  return Object.hasOwn(LANDMARK_RADIUS, kind);
}

function distance(a: Point, b: Point): number {
  return Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));
}

function along(from: Point, angle: number, metres: number): Point {
  const [c, s] = direction(angle);
  return [from[0] + c * metres, from[1] + s * metres];
}

/** The angle at which a footprint's local +y points along (x, y). */
function facing(x: number, y: number): number {
  return angleOf(y, 0 - x);
}

export function claimLandmarks(input: {
  recipe: TownRecipe;
  ground: Ground;
  frame: Frame;
  /** The town never built beside its shore: its docks are the river's. */
  inland?: boolean;
}): Claims {
  const { recipe, ground, frame } = input;
  const { seed } = recipe;
  const { centre, crossing, side, nrm } = frame;
  const course = ground.mainCourse;
  const plaza: Plaza = {
    x: centre[0],
    y: centre[1],
    angle: angleOf(frame.tan[0], frame.tan[1]),
    halfWidth: PLAZA_HALF_WIDTH,
    halfDepth: PLAZA_HALF_DEPTH,
  };
  const [cos, sin] = direction(plaza.angle);

  const landmarks: RawLandmark[] = [];
  const reserves: Reserve[] = [];
  const notes: TownNote[] = [];

  const isCleared = (x: number, y: number) => ground.clear(x, y) > CLEARED;
  /** Whether any of the disc is brushed empty: its middle, its rim and halfway. */
  const touchesCleared = (at: Point, radius: number) =>
    isCleared(at[0], at[1]) ||
    [radius / 2, radius].some((metres) =>
      Array.from({ length: 16 }, (_, i) => along(at, (i / 16) * TURN, metres)).some(([x, y]) => isCleared(x, y)),
    );

  function claim(
    kind: LandmarkKind,
    at: Point,
    angle: number,
    pin: string | null,
    { radius, stages }: { radius: number; stages: readonly (readonly [string, number])[] } = { radius: LANDMARK_RADIUS[kind], stages: STAGES[kind] },
  ): void {
    landmarks.push({
      id: idAt(kind, at[0], at[1]),
      kind,
      at,
      angle,
      radius,
      pin,
      // Dated as a generated one is, so a pin taken from a landmark where it stands moves no street that is laid for its
      // door; generate.ts stands a pinned one from the founding in its earliest form: the DM asked to see it.
      stages: stages.map(([form, raw]) => landmarkStage(kind, form, at, angle, raw)),
    });
    reserves.push({ x: at[0], y: at[1], r: radius });
  }

  const isClearOfReserves = (at: Point, radius: number) =>
    reserves.every((r) => distance(at, [r.x, r.y]) >= radius + r.r);
  const isFree = (at: Point, radius: number) => isClearOfReserves(at, radius) && !touchesCleared(at, radius);
  const onTownSide = (at: Point) => ground.side(at[0], at[1]) === side;
  const isDry = (at: Point, gap: number) => ground.waterGap(at[0], at[1]) >= gap;
  const inBounds = ([x, y]: Point, margin: number) => {
    const { x0, y0, x1, y1 } = ground.bounds;
    return x >= x0 + margin && x <= x1 - margin && y >= y0 + margin && y <= y1 - margin;
  };
  const inPlaza = ([x, y]: Point, margin: number) => {
    const dx = x - plaza.x;
    const dy = y - plaza.y;
    return (
      Math.abs(dx * cos + dy * sin) < plaza.halfWidth + margin &&
      Math.abs(dy * cos - dx * sin) < plaza.halfDepth + margin
    );
  };
  const clearOfTemples = (at: Point, gap: number) =>
    landmarks.every((l) => l.kind !== "temple" || distance(at, l.at) >= gap);

  const angleAt = (at: Point, low: number, high: number) =>
    randRange(seed, ANGLE, quantise(at[0]), quantise(at[1]), low, high);
  const towardCentre = (at: Point) => facing(centre[0] - at[0], centre[1] - at[1]);

  /** The point of the nearest river the DM drew, when it is close enough to turn to. */
  function drawnWater([x, y]: Point): Point | null {
    let best: Point | null = null;
    let bestGap = PIN_WATER_REACH;
    for (const stroke of recipe.strokes) {
      if (stroke.kind !== "river") continue;
      for (const path of stroke.paths) {
        const hit = nearestOnPolyline(path, x, y);
        const gap = hit.distance - stroke.radius;
        if (!(gap < bestGap)) continue;
        const a = path[hit.segment];
        const b = path[hit.segment + 1] ?? a;
        best = [a[0] + hit.t * (b[0] - a[0]), a[1] + hit.t * (b[1] - a[1])];
        bestGap = gap;
      }
    }
    return best;
  }

  /**
   * The angle a pinned landmark takes: the one the pin holds, when it came from a landmark the model drew (`Pin.angle`),
   * so that a landmark pinned where it stands stands as it did. Else drawn from the pin's id alone, because the centre,
   * the plaza and the proposed river all move with the seed. Only water the DM drew outranks that, for what stands on a bank.
   */
  function pinnedAngle(kind: LandmarkKind, at: Point, id: string, held: number | undefined): number {
    if (held !== undefined) return held;
    if (kind === "well") return 0;
    const water = kind === "mill" || kind === "docks" ? drawnWater(at) : null;
    if (water) return facing(water[0] - at[0], water[1] - at[1]);
    // A church still looks roughly east.
    const spread = kind === "temple" ? 0.25 : Math.PI;
    return randRange(stage(id), ANGLE, 0, 0, -spread, spread);
  }

  // Pins first, so everything generated can get out of their way. The brush outranks them.
  for (const pin of recipe.pins) {
    const { kind } = pin;
    const at: Point = [pin.x, pin.y];
    if (isLandmark(kind)) {
      if (touchesCleared(at, LANDMARK_RADIUS[kind])) {
        notes.push({ kind: "pin-unreachable", ref: pin.id });
        continue;
      }
      claim(kind, at, pinnedAngle(kind, at, pin.id, pin.angle), pin.id);
    } else if (kind === "place") reserves.push({ x: pin.x, y: pin.y, r: PLACE_RADIUS });
    else continue;
    if (ground.waterGap(pin.x, pin.y) <= 0) notes.push({ kind: "pin-in-water", ref: pin.id });
  }
  const pinned = new Set<TownPinKind>(recipe.pins.map((p) => p.kind));

  if (!pinned.has("temple")) {
    const radius = LANDMARK_RADIUS.temple;
    const bearing = angleOf(nrm[0], nrm[1]);
    const first = randRange(seed, TEMPLE, 0, 0, -0.6, 0.6);
    const at = [78, 94, 110]
      .flatMap((metres) => [first, 0, -0.3, 0.3, -0.6, 0.6].map((turn) => along(centre, bearing + turn, metres)))
      .find((p) => isDry(p, radius) && isFree(p, radius));
    if (at) claim("temple", at, angleAt(at, -0.25, 0.25), null);
  }

  if (!pinned.has("keep")) {
    let best: Point | null = null;
    let bestHeight = -Infinity;
    let bestCrest: Point | null = null;
    let bestCrestHeight = -Infinity;
    for (let i = 0; i < 40; i++) {
      const at = along(centre, (i / 40) * TURN, 190 + 90 * rand01(seed, KEEP, i, 0));
      if (!inBounds(at, 80) || !onTownSide(at) || !isDry(at, 70)) continue;
      if (!clearOfTemples(at, 110) || !isFree(at, LANDMARK_RADIUS.keep)) continue;
      const height = ground.height(at[0], at[1]);
      // Strictly higher: the earlier candidate keeps a tie.
      if (height > bestHeight) {
        best = at;
        bestHeight = height;
      }
    }
    // A cliff in reach, brushed or natural, gives the keep a crest to stand on, when one of its candidates is free.
    for (const candidate of crestSites()) {
      const height = ground.height(candidate[0], candidate[1]);
      if (bestCrest !== null && !(height > bestCrestHeight)) continue;
      if (!inBounds(candidate, 80) || !onTownSide(candidate) || !isDry(candidate, 70)) continue;
      if (clearOfTemples(candidate, 110) && isClearOfReserves(candidate, LANDMARK_RADIUS.keep) && !touchesCleared(candidate, CREST_BODY)) {
        bestCrest = candidate;
        bestCrestHeight = height;
      }
    }
    if (bestCrest) {
      best = bestCrest;
      bestHeight = bestCrestHeight;
    }
    const fallback: Point = [centre[0] + nrm[0] * 230, centre[1] + nrm[1] * 230];
    const at = best ?? (touchesCleared(fallback, LANDMARK_RADIUS.keep) ? null : fallback);
    if (at) claim("keep", at, angleAt(at, 0, TURN), null);
  }

  /**
   * Sites on the high side of every cliff, a little back from its crest, where the keep's ring of
   * candidates reaches. The face lies on the low side, so a site on the high one stands clear of it.
   */
  function crestSites(): Point[] {
    const sites: Point[] = [];
    for (const { points } of [...cliffEdges(recipe.strokes), ...ground.crags]) {
      for (let i = 1; i < points.length - 1; i++) {
        const gone = distance(points[i], centre);
        if (gone < CREST_NEAR || gone > CREST_FAR) continue;
        const length = distance(points[i - 1], points[i + 1]);
        if (!(length > 0)) continue;
        const nx = -(points[i + 1][1] - points[i - 1][1]) / length;
        const ny = (points[i + 1][0] - points[i - 1][0]) / length;
        const [x, y] = points[i];
        const left = ground.height(x + nx * CREST_BACK, y + ny * CREST_BACK);
        const right = ground.height(x - nx * CREST_BACK, y - ny * CREST_BACK);
        if (left === right) continue;
        const to = left > right ? 1 : -1;
        for (const back of CREST_BACKS) sites.push([x + nx * to * back, y + ny * to * back]);
      }
    }
    return sites;
  }

  /** The bank points of the course whose distance from the crossing is in range, on the town's side. */
  function bankSites(near: number, far: number, setBack: number, downstreamOnly: boolean) {
    if (!course || !crossing) return [];
    const { points, halfWidth } = course;
    const from = downstreamOnly ? nearestOnPolyline(points, crossing[0], crossing[1]) : null;
    const sites: { at: Point; angle: number }[] = [];
    for (let i = 1; i < points.length - 1; i++) {
      if (from && i <= from.segment + from.t) continue;
      const gone = distance(points[i], crossing);
      const length = distance(points[i - 1], points[i + 1]);
      if (gone < near || gone > far || !(length > 0)) continue;
      const nx = -(points[i + 1][1] - points[i - 1][1]) / length;
      const ny = (points[i + 1][0] - points[i - 1][0]) / length;
      const off = halfWidth[i] + setBack;
      // Both banks: claimBank takes the one on the town's side.
      for (const to of [1, -1]) {
        const at: Point = [points[i][0] + nx * to * off, points[i][1] + ny * to * off];
        sites.push({ at, angle: facing(0 - nx * to, 0 - ny * to) });
      }
    }
    return sites;
  }

  function claimBank(kind: "mill" | "docks", sites: { at: Point; angle: number }[]): void {
    const site = sites.find(
      ({ at }) => onTownSide(at) && inBounds(at, 0) && ground.waterGap(at[0], at[1]) > 0 && isFree(at, LANDMARK_RADIUS[kind]),
    );
    if (site) claim(kind, site.at, site.angle, null);
  }

  if (!pinned.has("mill")) claimBank("mill", bankSites(150, 210, 7, false));

  if (!pinned.has("well")) {
    for (let i = 0; i < 24; i++) {
      const at = along(centre, rand01(seed, WELL, i, 0) * TURN, 55 + 60 * rand01(seed, WELL, i, 1));
      if (!onTownSide(at) || !isDry(at, 30) || inPlaza(at, 20)) continue;
      if (!clearOfTemples(at, 50) || !isFree(at, LANDMARK_RADIUS.well)) continue;
      claim("well", at, 0, null);
      break;
    }
  }

  if (!pinned.has("hall")) {
    const radius = LANDMARK_RADIUS.hall;
    const edge = rand01(seed, HALL, 0, 0) < 0.5 ? -1 : 1;
    // Against a long edge first, then a row or two back if that is taken.
    const at = [8, 26, 44]
      .flatMap((back) =>
        [edge, -edge].flatMap((to) =>
          [0, -16, 16].map((shift): Point => {
            const out = to * (plaza.halfDepth + back);
            return [plaza.x + cos * shift - sin * out, plaza.y + sin * shift + cos * out];
          }),
        ),
      )
      .find((p) => isDry(p, radius) && onTownSide(p) && isFree(p, radius));
    if (at) claim("hall", at, plaza.angle, null);
  }

  if (!pinned.has("guildhall")) {
    const radius = LANDMARK_RADIUS.guildhall;
    const toward = crossing
      ? angleOf(crossing[0] - centre[0], crossing[1] - centre[1])
      : angleOf(0 - nrm[0], 0 - nrm[1]);
    const hand = rand01(seed, GUILDHALL, 0, 0) < 0.5 ? -1 : 1;
    const at = [90, 105, 75]
      .flatMap((metres) =>
        [0.9, -0.9, 1.3, -1.3, 1.8, -1.8, 2.5, -2.5].map((turn) => along(centre, toward + hand * turn, metres)),
      )
      .find((p) => isDry(p, radius) && onTownSide(p) && !inPlaza(p, radius) && isFree(p, radius));
    if (at) claim("guildhall", at, towardCentre(at), null);
  }

  // A town on a sea or a great lake is a port there and has no river quay: one town, one set of docks.
  if (!pinned.has("docks")) {
    const port = input.inland ? null : harbourSite({
      ground,
      centre,
      largest: recipe.land?.sea?.lake === "small" ? "quay" : "harbour",
      // Either bank: a sea beyond the river is still this town's sea, over the bridge.
      free: (at, radius) => inBounds(at, radius) && isFree(at, radius),
    });
    if (port) claim("docks", port.at, facing(port.toWater[0], port.toWater[1]), null, port);
    else claimBank("docks", bankSites(60, 140, 3, true));
  }

  const ring = boxCorners({
    x: plaza.x,
    y: plaza.y,
    cos,
    sin,
    halfW: plaza.halfWidth,
    halfD: plaza.halfDepth,
  });
  // The plaza itself cannot move, the roads meet there, so brushed ground leaves it without a square.
  const bare = SPAN.some((u) =>
    SPAN.some((v) => {
      const dx = u * plaza.halfWidth;
      const dy = v * plaza.halfDepth;
      return isCleared(plaza.x + cos * dx - sin * dy, plaza.y + sin * dx + cos * dy);
    }),
  );
  if (bare) {
    for (const pin of recipe.pins) {
      if (pin.kind === "market") notes.push({ kind: "pin-unreachable", ref: pin.id });
    }
  }
  // Uneven, and well inside the market that succeeds it on the same ground.
  const green = Array.from({ length: GREEN_CORNERS }, (_, i): Point => {
    const reach = randRange(seed, GREEN, i, 0, GREEN_REACH[0], GREEN_REACH[1]);
    const [c, s] = direction((i / GREEN_CORNERS) * TURN);
    const u = c * reach * plaza.halfWidth;
    const v = s * reach * plaza.halfDepth;
    return [plaza.x + cos * u - sin * v, plaza.y + sin * u + cos * v];
  });
  const square: Square = {
    id: idAt("square", plaza.x, plaza.y),
    stages: bare
      ? []
      : [
          { born: 0.22, kind: "green", ring: green },
          { born: 0.5, kind: "market", ring },
        ],
  };

  return { landmarks, plaza, reserves, square, notes };
}
