/*
 * The landmarks in plan (#1456). A landmark is the one thing on the sheet drawn in the rubric: its parts take
 * the red wash, a heavy outline and a longer shadow than any house, and each part lifts what lies under it
 * before it is drawn, so a nave and its transept cross as one building. Enclosures are walls, drawn by the walls' own code. What a landmark is made of is read
 * from the part's role; nothing here knows a kind by name.
 */
import { gapSkips, rubbleIn } from "@/mapwright/lib/ink/declineBuildings";
import { landmarkFalls } from "@/mapwright/lib/ink/decline";
import { burntAt, charInk, guttedPlan } from "@/mapwright/lib/ink/declineFire";
import { wetAt } from "@/mapwright/lib/ink/declineFlood";
import { awashPlan } from "@/mapwright/lib/ink/declineFloodHouses";
import { rand01, stage } from "@/mapwright/lib/hash";
import type { Roofing } from "@/mapwright/lib/ink/inkRoofs";
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import { inkTowers, inkWall } from "@/mapwright/lib/ink/inkWalls";
import type { Pigment, Weight } from "@/mapwright/lib/ink/types";
import { quantise } from "@/mapwright/lib/town/params";
import { direction } from "@/mapwright/lib/trig";
import type { BuildingPart, LandmarkStage, Landmark } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const HACHURE = stage("ink.landmark.mound");
const GRAVE = stage("ink.landmark.grave");

/** Smallest a part is drawn, in units, long side: a well on a city sheet would otherwise be a speck. */
const FLOOR = 5;
const MOST_ENLARGED = 2;
const HACHURES = 52;
const PLANK = 2.4;
const TURN = 2 * Math.PI;
const CIRCLE = Array.from({ length: 16 }, (_, i) => direction((i / 16) * TURN));

interface RoleLook {
  pigment: Pigment;
  strength: number;
  weight: Weight;
  /** Times the house's drop shadow. */
  reach: number;
  kind: "roof" | "crossed" | "wheel" | "well" | "planks";
}

const RUBRIC = (strength: number, reach = 1.6, kind: RoleLook["kind"] = "roof"): RoleLook => ({
  pigment: "rubric",
  strength,
  weight: 3,
  reach,
  kind,
});

const ROLES: Record<string, RoleLook> = {
  nave: RUBRIC(0.62),
  chancel: RUBRIC(0.62),
  transept: RUBRIC(0.62),
  tower: RUBRIC(0.9, 2.2, "crossed"),
  donjon: RUBRIC(0.85, 2.2, "crossed"),
  range: { pigment: "roof", strength: 0.85, weight: 3, reach: 1.6, kind: "roof" },
  hall: RUBRIC(0.5),
  wing: RUBRIC(0.5),
  mill: RUBRIC(0.7),
  wheel: { pigment: "earth", strength: 0.7, weight: 2, reach: 0.5, kind: "wheel" },
  well: { pigment: "stone", strength: 0.85, weight: 2, reach: 0.8, kind: "well" },
  quay: { pigment: "stone", strength: 0.85, weight: 2, reach: 0.4, kind: "planks" },
  jetty: { pigment: "earth", strength: 0.75, weight: 2, reach: 0.4, kind: "planks" },
  mole: { pigment: "stone", strength: 0.9, weight: 3, reach: 0.4, kind: "planks" },
  boat: { pigment: "earth", strength: 0.85, weight: 1, reach: 0.3, kind: "planks" },
  warehouse: { pigment: "roof", strength: 0.85, weight: 2, reach: 1.4, kind: "roof" },
};

const FALLBACK = ROLES.hall;

/** The ring and ridge grown about their middle until the long side is `FLOOR` units, but never past twice. */
function enlarged(roofing: Roofing, part: BuildingPart): BuildingPart {
  const { long, centre } = roofing.measure(part.ring);
  if (long >= FLOOR || long === 0) return part;
  const f = Math.min(MOST_ENLARGED, FLOOR / long);
  const [cx, cy] = centre;
  const grow = ([x, y]: Point): Point => [cx + (x - cx) * f, cy + (y - cy) * f];
  return { ...part, ring: part.ring.map(grow), ridge: [grow(part.ridge[0]), grow(part.ridge[1])] };
}

function circle(cx: number, cy: number, r: number): number[] {
  return CIRCLE.flatMap(([c, s]) => [cx + c * r, cy + s * r]);
}

function planks(roofing: Roofing, ring: readonly Point[], key: number): void {
  const { sheet, pen } = roofing.input;
  const [a, b, c, d] = ring;
  const first = Math.sqrt((b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1]));
  const second = Math.sqrt((c[0] - b[0]) * (c[0] - b[0]) + (c[1] - b[1]) * (c[1] - b[1]));
  const [from, to, back, front] = first >= second ? [a, b, d, c] : [b, c, a, d];
  const length = Math.max(first, second);
  const count = Math.min(40, Math.floor(length / PLANK));
  for (let i = 1; i < count; i++) {
    const f = i / count;
    pen.tick(
      sheet.x(from[0] + (to[0] - from[0]) * f),
      sheet.y(from[1] + (to[1] - from[1]) * f),
      sheet.x(back[0] + (front[0] - back[0]) * f),
      sheet.y(back[1] + (front[1] - back[1]) * f),
      { id: "landmark-plank", weight: 0, alpha: 0.6, key: key + i },
    );
  }
}

function drawPart(roofing: Roofing, landmark: Landmark, source: BuildingPart, index: number, fallen: boolean): void {
  const { sheet, pen } = roofing.input;
  const look = ROLES[source.role] ?? FALLBACK;
  const part = enlarged(roofing, source);
  const { ring } = part;
  const base = ring.flatMap(([x, y]) => [sheet.x(x), sheet.y(y)]);
  const key = keyAt(landmark.at[0], landmark.at[1], 100 + index);
  const { detail } = roofing.measure(ring);
  const [lx, ly] = landmark.at;
  // Fire guts a roofed part: every wall stands, the roof and ridge are gone.
  if (roofing.input.harm && (look.kind === "roof" || look.kind === "crossed") && burntAt(roofing.input, lx, ly)) {
    roofing.erase(base);
    const path = roofing.outline(ring);
    guttedPlan(roofing, ring, path, key);
    pen.edges(path, true, { id: "landmark", weight: look.weight, rgb: charInk(roofing.input.mood), key });
    roofing.commit();
    return;
  }

  roofing.shadow(ring, look.reach);
  // A fallen landmark keeps its parts and its colour, thinner: a temple is still a cross of nave and transept, its roof gone.
  roofing.wash(base, look.pigment, fallen ? look.strength * 0.55 : look.strength);
  roofing.erase(base);
  if (look.kind === "roof") {
    roofing.part(part, { detail: fallen ? "mini" : detail, hip: false, weight: look.weight, id: "landmark" }, key);
  } else if (look.kind === "crossed" && ring.length === 4 && detail !== "mini") {
    const x = (p: Point) => [sheet.x(p[0]), sheet.y(p[1])] as const;
    for (const [i, j] of [
      [0, 2],
      [1, 3],
    ]) {
      const [x0, y0] = x(ring[i]);
      const [x1, y1] = x(ring[j]);
      pen.tick(x0, y0, x1, y1, { id: "landmark-cross", weight: detail === "full" ? 1 : 0, alpha: 0.75, key: key + i });
    }
  } else if ((look.kind === "wheel" || look.kind === "well") && ring.length === 8) {
    const spokes = look.kind === "wheel" ? [0, 1, 2, 3] : [0, 2];
    for (const i of spokes) {
      pen.tick(sheet.x(ring[i][0]), sheet.y(ring[i][1]), sheet.x(ring[i + 4][0]), sheet.y(ring[i + 4][1]), {
        id: "landmark-spoke",
        weight: 0,
        alpha: 0.8,
        key: key + i,
      });
    }
  } else if (look.kind === "planks" && ring.length === 4 && detail === "full" && !roofing.draft) {
    planks(roofing, ring, key);
  }
  const { decline } = roofing.input;
  const gaps = fallen && decline ? gapSkips(decline, `landmark:${landmark.id}:${index}`, ring.length, 0.5) : undefined;
  pen.edges(roofing.outline(ring), true, { id: "landmark", weight: look.weight, key }, gaps);
  if (fallen && detail !== "mini") rubbleIn(pen, sheet.seed, ring, (m) => sheet.x(m), (m) => sheet.y(m), 3, key);
  if (look.kind !== "planks" && wetAt(roofing.input, lx, ly)) awashPlan(roofing, roofing.outline(ring), key);
  roofing.commit();
}

/** An enclosure is a wall of the same two kinds as the town's: a ditch and stakes, or stone with its towers. */
function drawEnclosure(roofing: Roofing, landmark: Landmark, enclosure: NonNullable<LandmarkStage["enclosure"]>): void {
  const { input, sink } = roofing;
  const id = `landmark:${landmark.id}`;
  const style = enclosure.kind === "curtain" ? "stone" : enclosure.kind;
  inkWall(input, sink, { id, runs: [enclosure.ring], closed: true, centre: landmark.at }, style);
  if (style === "stone") inkTowers(input, sink, `${id}:tower`, enclosure.towers);
}

function drawMound(roofing: Roofing, landmark: Landmark, radius: number): void {
  const { sheet, pen } = roofing.input;
  const [mx, my] = landmark.at;
  roofing.wash(circle(sheet.x(mx), sheet.y(my), sheet.len(radius)), "earth", 0.35);
  const [qx, qy] = [quantise(mx), quantise(my)];
  for (let i = 0; i < HACHURES; i++) {
    const [c, s] = direction((i / HACHURES) * TURN);
    const from = radius + 3 * (rand01(sheet.seed, HACHURE, qx, qy, i) - 0.5);
    const to = from + 7 + 6 * rand01(sheet.seed, HACHURE, qx, qy, i + HACHURES);
    pen.tick(sheet.x(mx + c * from), sheet.y(my + s * from), sheet.x(mx + c * to), sheet.y(my + s * to), {
      id: "landmark-mound",
      weight: 0,
      alpha: 0.5,
      key: keyAt(mx, my, 300 + i),
    });
  }
}

function drawGraves(roofing: Roofing, landmark: Landmark): void {
  const { sheet, pen } = roofing.input;
  const [mx, my] = landmark.at;
  const [qx, qy] = [quantise(mx), quantise(my)];
  for (let i = 0; i < 9; i++) {
    const turn = landmark.angle + Math.PI / 2 + (rand01(sheet.seed, GRAVE, qx, qy, i) - 0.5) * 1.6;
    const [c, s] = direction(turn);
    const reach = 14 + 12 * rand01(sheet.seed, GRAVE, qx, qy, i + 9);
    const x = sheet.x(mx + c * reach);
    const y = sheet.y(my + s * reach);
    const stroke = { id: "landmark-grave", weight: 0 as Weight, alpha: 0.7 };
    pen.tick(x, y - 1.6, x, y + 1.6, { ...stroke, key: keyAt(mx, my, 500 + i) });
    pen.tick(x - 1, y - 0.6, x + 1, y - 0.6, { ...stroke, key: keyAt(mx, my, 600 + i) });
  }
}

export function inkLandmarks(roofing: Roofing): void {
  const { town, sheet, decline } = roofing.input;
  for (const landmark of town.landmarks) {
    const stage = landmark.stages[landmark.stages.length - 1];
    if (!stage || !sheet.visible(landmark.at[0], landmark.at[1], landmark.radius + 20)) continue;
    if (stage.mound) drawMound(roofing, landmark, stage.mound);
    if (stage.enclosure) drawEnclosure(roofing, landmark, stage.enclosure);
    if (landmark.kind === "temple" && sheet.k > 1.1) drawGraves(roofing, landmark);
    const fallen = landmarkFalls(decline, landmark.id);
    stage.parts.forEach((part, index) => drawPart(roofing, landmark, part, index, fallen));
  }
}
