/*
 * The ground the landmarks claim before any street is laid (#1456): the plaza and its square, then temple,
 * keep, mill, well, hall, guildhall and docks. A pin of a kind stands exactly where the DM put it and replaces
 * the generated one; generated ones give way to every pin and to each other. Every draw is keyed by a position
 * or a fixed salt, so moving a pin changes another landmark only when that one has to get out of its way.
 */
import { rand01, randRange, stage } from "@/mapwright/lib/hash";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { boxCorners } from "@/mapwright/lib/town/geom";
import { LANDMARK_RADIUS, landmarkStage } from "@/mapwright/lib/town/landmarkPlans";
import { idAt, quantise } from "@/mapwright/lib/town/params";
import type { Claims, Frame, Ground, Plaza, RawLandmark, Reserve } from "@/mapwright/lib/town/stageTypes";
import { angleOf, direction } from "@/mapwright/lib/trig";
import type { LandmarkKind, TownNote, TownPinKind, TownRecipe } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const ANGLE = stage("town.landmarkAngle");
const TEMPLE = stage("town.temple");
const KEEP = stage("town.keep");
const WELL = stage("town.well");
const HALL = stage("town.hall");
const GUILDHALL = stage("town.guildhall");

const PLAZA_HALF_WIDTH = 27;
const PLAZA_HALF_DEPTH = 19;
const PLACE_RADIUS = 12;
const TURN = 2 * Math.PI;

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

export function claimLandmarks(input: { recipe: TownRecipe; ground: Ground; frame: Frame }): Claims {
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

  function claim(kind: LandmarkKind, at: Point, angle: number, pin: string | null): void {
    const radius = LANDMARK_RADIUS[kind];
    landmarks.push({
      id: idAt(kind, at[0], at[1]),
      kind,
      at,
      angle,
      radius,
      pin,
      stages: STAGES[kind].map(([form, raw]) => landmarkStage(kind, form, at, angle, raw)),
    });
    reserves.push({ x: at[0], y: at[1], r: radius });
  }

  const isFree = (at: Point, radius: number) => reserves.every((r) => distance(at, [r.x, r.y]) >= radius + r.r);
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

  /** The angle a pinned landmark takes, from where it stands. */
  function pinnedAngle(kind: LandmarkKind, at: Point): number {
    if (kind === "temple") return angleAt(at, -0.25, 0.25);
    if (kind === "keep") return angleAt(at, 0, TURN);
    if (kind === "hall") return plaza.angle;
    if (kind === "guildhall") return towardCentre(at);
    if (kind === "well" || !course) return 0;
    const hit = nearestOnPolyline(course.points, at[0], at[1]);
    const a = course.points[hit.segment];
    const b = course.points[hit.segment + 1] ?? a;
    return facing(a[0] + hit.t * (b[0] - a[0]) - at[0], a[1] + hit.t * (b[1] - a[1]) - at[1]);
  }

  // Pins first, so everything generated can get out of their way.
  for (const pin of recipe.pins) {
    const { kind } = pin;
    const at: Point = [pin.x, pin.y];
    if (isLandmark(kind)) claim(kind, at, pinnedAngle(kind, at), pin.id);
    else if (kind === "place") reserves.push({ x: pin.x, y: pin.y, r: PLACE_RADIUS });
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
    const at: Point = best ?? [centre[0] + nrm[0] * 230, centre[1] + nrm[1] * 230];
    claim("keep", at, angleAt(at, 0, TURN), null);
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

  if (!pinned.has("docks")) claimBank("docks", bankSites(60, 140, 3, true));

  const ring = boxCorners({
    x: plaza.x,
    y: plaza.y,
    cos,
    sin,
    halfW: plaza.halfWidth,
    halfD: plaza.halfDepth,
  });
  const square = {
    id: idAt("square", plaza.x, plaza.y),
    stages: [
      { born: 0.22, kind: "green" as const, ring },
      { born: 0.5, kind: "market" as const, ring },
    ],
  };

  return { landmarks, plaza, reserves, square, notes };
}
