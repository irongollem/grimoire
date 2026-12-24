/*
 * What a land may name at a year and a view (#1456, story 10): the places born by the year at the tier it has grown
 * them to, the realms that exist, the seas, ranges and woods, the rivers the view is near enough to letter, the named
 * passes and ruins, and, on a close region, the few hamlets nearest the middle. Each carries the size, face and tone
 * it is lettered at and the way its spot is searched; none is ever shrunk. The list is bounded and sorted in the order
 * the placer takes it: the greater first, the older before the younger, then by id.
 */
import { boxOf, fortsShown, placeSettlements } from "@/mapwright/lib/ink/land/landSettlements";
import { hamletBoxes, hamletFalls, hamletsIn } from "@/mapwright/lib/ink/land/landRegion";
import {
  featureFont,
  featureRgb,
  featureSize,
  hamletFont,
  hamletSize,
  nearness,
  placeFont,
  placeSize,
  realmFont,
} from "@/mapwright/lib/ink/land/landLabelKit";
import { realmShapes } from "@/mapwright/lib/ink/land/landRealmShape";
import { riverLines } from "@/mapwright/lib/ink/land/landRiverLines";
import { stemsOf } from "@/mapwright/lib/land/stems";
import type { LandDraw } from "@/mapwright/lib/ink/land/landTypes";
import { looksBack } from "@/mapwright/lib/ink/land/landTypes";
import { graded } from "@/mapwright/lib/ink/moods";
import { mix } from "@/mapwright/lib/ink/palette";
import { ZONE_TONES } from "@/mapwright/lib/ink/land/landGroundWash";
import type { LinePath } from "@/mapwright/lib/ink/streetSpots";
import { letter } from "@/mapwright/lib/ink/textPath";
import type { Box, FontSpec, LandLabelKind, Rgb } from "@/mapwright/lib/ink/types";
import { DETAIL_WIDTH } from "@/mapwright/lib/land/detailParams";
import { clamp } from "@/mapwright/lib/town/params";
import type { Point } from "@/mapwright/public/types";

/** The most names a sheet is asked to place. */
export const MOST_CANDIDATES = 400;
/** Hamlets are named on every view that draws them, and only this many, nearest the middle (a name with no room is dropped, its house stays). */
const HAMLET_NAMES_WIDTH = DETAIL_WIDTH;
const MOST_HAMLETS = 120;
/** Rivers are lettered from this near, and only the ones that carry this much. */
const RIVER_NEAR = 1.1;
const RIVER_FLOW = 400;
/** Units: a realm's name is set no smaller than this, and no larger than that. */
export const REALM_LEAST = 14;
const REALM_MOST = 32;
/** The share of a realm's long reach its name may fill. */
const REALM_FILL = 0.9;

export type Placing =
  | { form: "beside"; box: Box }
  | { form: "centred"; x: number; y: number }
  | { form: "axis"; x: number; y: number; axes: (readonly [number, number])[] }
  | { form: "along"; lines: LinePath[] };

export interface LandCandidate {
  id: string;
  kind: LandLabelKind;
  /** The order names are taken in: the greater first. */
  weight: number;
  born: number;
  text: string;
  font: FontSpec;
  rgb: Rgb;
  alpha: number;
  /** Metres: keys the hand's letter jitter. */
  anchor: Point;
  /** The symbol the name stands beside, which it may stand close to. */
  owner: string | null;
  /** When it takes a patch on a painting, lower first; absent for one that never does. */
  patchTurn?: number;
  /** A village, hamlet or watch tower: a painting may leave it off. */
  small?: true;
  /** Where its letters must stand: a sea's name on water, a realm's mostly on land. Anywhere where absent. */
  ground?: "water" | "land";
  place: Placing;
}

/** What a land names, in the order of the placer's turns. */
const WEIGHT = { capital: 100, city: 90, realm: 85, sea: 80, town: 70, range: 60, river: 55, peak: 52, wood: 50, desert: 50, lake: 54, mark: 40, village: 35, hamlet: 30, fort: 28 } as const;
const PLACE_WEIGHT = [WEIGHT.village, WEIGHT.town, WEIGHT.city, WEIGHT.capital] as const;

export interface Candidates {
  list: LandCandidate[];
  /** Names that cannot be set at a legible size and so are never offered to the placer. */
  tooSmall: string[];
}

function places(draw: LandDraw, near: number, out: LandCandidate[]): void {
  const { fonts, hand, mood } = draw;
  for (const p of placeSettlements(draw)) {
    const size = placeSize(p.tier, near);
    if (size === null || p.s.name.trim() === "") continue;
    out.push({
      id: `place:${p.s.id}`,
      kind: "place",
      weight: PLACE_WEIGHT[p.tier],
      born: p.s.born,
      text: p.s.name,
      // A fallen place is lettered like the ruins: small and italic.
      font: p.fallen ? featureFont(fonts, "mark", featureSize("mark", near)) : placeFont(fonts, p.tier, size),
      rgb: p.fallen ? featureRgb(draw, "mark") : p.tier === 3 ? mood.tones.rubric : hand.ink,
      alpha: 0.96,
      anchor: [p.s.x, p.s.y],
      owner: `place:${p.s.id}`,
      // The capital before the realms, the cities after them.
      ...(p.tier === 3 && { patchTurn: 0 }),
      ...(p.tier === 2 && { patchTurn: 2 }),
      ...(p.tier === 0 && { small: true as const }),
      place: { form: "beside", box: boxOf(draw, p) },
    });
  }
}

function hamlets(draw: LandDraw, near: number, out: LandCandidate[]): void {
  const { view, fonts, hand } = draw;
  if (view.width > HAMLET_NAMES_WIDTH) return;
  const boxes = hamletBoxes(draw);
  const nearest = hamletsIn(draw)
    .map((h, i) => ({ h, box: boxes[i], d: (h.x - view.cx) * (h.x - view.cx) + (h.y - view.cy) * (h.y - view.cy) }))
    .filter((e) => e.h.name.trim() !== "")
    .sort((a, b) => a.d - b.d || (a.h.id < b.h.id ? -1 : 1))
    .slice(0, MOST_HAMLETS);
  for (const { h, box } of nearest) {
    out.push({
      id: `place:${h.id}`,
      kind: "place",
      weight: WEIGHT.hamlet,
      born: h.born,
      text: h.name,
      // A fallen hamlet is lettered like the ruins: small and italic.
      font: hamletFalls(draw, h) ? featureFont(fonts, "mark", featureSize("mark", near)) : hamletFont(fonts, hamletSize(near)),
      rgb: hamletFalls(draw, h) ? featureRgb(draw, "mark") : hand.ink,
      alpha: 0.9,
      anchor: [h.x, h.y],
      owner: `place:${h.id}`,
      small: true,
      place: { form: "beside", box },
    });
  }
}

/** A realm's name in its zone's colour, darkened toward the ink, large and wide-set across its long axis. */
function realms(draw: LandDraw, out: LandCandidate[], tooSmall: string[]): void {
  const { sheet, model, fonts, measure, mood, hand, era, view } = draw;
  const shapes = realmShapes(model.grid, era.realm);
  // In another year a realm may hold only a march or two, and a DM tells the story by its name: it is lettered at the
  // least size and runs past its ground, where today's too-small realm goes unnamed as it always has.
  const past = looksBack(draw);
  for (const realm of era.realms) {
    const shape = shapes.get(realm.id);
    const [mx, my] = realm.label;
    if (realm.name.trim() === "" || !sheet.visible(mx, my, -0.1 * view.width)) continue;
    const id = `realm:${realm.id}`;
    // A realm that holds no ground has nothing to letter across.
    if (!shape) {
      tooSmall.push(id);
      continue;
    }
    // The reach the name has along its axis, and the size the realm's own spread asks for, shrunk (never squashed) to fit.
    const reach = sheet.len(shape.reach) * REALM_FILL;
    const wanted = clamp(sheet.len(Math.sqrt(shape.area)) * 0.075, REALM_LEAST + 3, REALM_MOST);
    const width = letter(realm.name, realmFont(fonts, wanted), measure).width;
    const fits = width > reach ? (wanted * reach) / width : wanted;
    const size = past ? Math.max(fits, REALM_LEAST) : fits;
    if (size < REALM_LEAST) {
      tooSmall.push(id);
      continue;
    }
    // On dark paper the ink is the light one, and a zone's tone needs more of it to be read.
    const lit = hand.ink[0] + hand.ink[1] + hand.ink[2] > hand.paperRgb[0] + hand.paperRgb[1] + hand.paperRgb[2];
    const tone = mix(graded(mood.mood.light, ZONE_TONES[era.tone(realm.id) % ZONE_TONES.length]), hand.ink, lit ? 0.8 : past ? 0.72 : 0.58);
    out.push({
      id,
      kind: "realm",
      weight: WEIGHT.realm,
      born: realm.born,
      text: realm.name,
      font: realmFont(fonts, size),
      rgb: tone,
      alpha: past ? 0.95 : 0.78,
      anchor: realm.label,
      owner: null,
      patchTurn: 1,
      ground: "land",
      place: { form: "axis", x: sheet.x(mx), y: sheet.y(my), axes: halfTilts(shape.cos, shape.sin) },
    });
  }
}

/** The realm's own lean, the half of it, and level: the leans its name is tried at, in that order. */
function halfTilts(cos: number, sin: number): (readonly [number, number])[] {
  const mid = Math.sqrt((1 + cos) / 2);
  return [[cos, sin], [mid, sin / (2 * mid)], [1, 0]];
}

const FEATURE_LOOK = { sea: "sea", range: "range", peak: "peak", wood: "wood", desert: "desert" } as const;

function features(draw: LandDraw, near: number, out: LandCandidate[]): void {
  const { sheet, model, fonts, hand } = draw;
  for (const f of model.features) {
    if (f.name.trim() === "" || !sheet.visible(f.x, f.y, 0)) continue;
    const look = FEATURE_LOOK[f.kind];
    out.push({
      id: `feature:${f.kind}:${f.name}`,
      kind: f.kind === "sea" ? "sea" : "feature",
      weight: WEIGHT[look],
      born: 0,
      text: f.name,
      font: featureFont(fonts, look, featureSize(look, near)),
      rgb: featureRgb(draw, look),
      alpha: look === "sea" ? 0.82 : 0.92 * hand.inkAlpha,
      anchor: [f.x, f.y],
      owner: null,
      // A sea's name is on water; a range's, a wood's, a desert's and a peak's are on land.
      ground: f.kind === "sea" ? ("water" as const) : ("land" as const),
      place: { form: "centred", x: sheet.x(f.x), y: sheet.y(f.y) },
    });
  }
}

function rivers(draw: LandDraw, near: number, out: LandCandidate[]): void {
  if (near < RIVER_NEAR) return;
  const { model, fonts } = draw;
  // A river is lettered along its whole course: its reaches between lakes are often too short for a name.
  const stems = stemsOf(model.rivers);
  for (const stem of stems) {
    const river = stem.map((i) => model.rivers[i]).find((r) => r.name);
    if (!river || !river.name) continue;
    const course = { ...river, points: stem.flatMap((i) => model.rivers[i].points), flow: stem.flatMap((i) => model.rivers[i].flow) };
    if (Math.max(...course.flow) < RIVER_FLOW) continue;
    const lines = riverLines(draw, course);
    if (lines.length === 0) continue;
    out.push({
      id: `river:${river.id}`,
      kind: "river",
      weight: WEIGHT.river,
      born: 0,
      text: river.name,
      font: featureFont(fonts, "river", featureSize("river", near)),
      rgb: featureRgb(draw, "river"),
      alpha: 0.95,
      anchor: course.points[Math.floor(course.points.length / 2)],
      owner: null,
      place: { form: "along", lines },
    });
  }
}

/** A large lake's name stands beside it, in the rivers' lettering. */
function lakes(draw: LandDraw, near: number, out: LandCandidate[]): void {
  const { sheet, model, fonts } = draw;
  for (const lake of model.lakes) {
    if (!lake.name) continue;
    const xs = lake.ring.map(([x]) => sheet.x(x));
    const ys = lake.ring.map(([, y]) => sheet.y(y));
    const box = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
    if (box.x1 < 0 || box.y1 < 0 || box.x0 > sheet.width || box.y0 > sheet.height) continue;
    out.push({
      id: `lake:${lake.id}`,
      kind: "lake",
      weight: WEIGHT.lake,
      born: 0,
      text: lake.name,
      font: featureFont(fonts, "river", featureSize("river", near)),
      rgb: featureRgb(draw, "river"),
      alpha: 0.95,
      anchor: lake.ring[0],
      owner: null,
      place: { form: "beside", box },
    });
  }
}

/** Named passes and ruins, small and italic, beside their marks. */
function marks(draw: LandDraw, near: number, symbols: ReadonlyMap<string, Box>, out: LandCandidate[]): void {
  const { model, fonts } = draw;
  const named = [
    ...model.passes.map((m, i) => ({ id: `pass:${i}`, m })),
    ...model.ruins.map((m, i) => ({ id: `ruin:${i}`, m })),
  ];
  for (const { id, m } of named) {
    const box = symbols.get(id);
    if (!m.name || !box) continue;
    out.push({
      id: `mark:${id}`,
      kind: "mark",
      weight: WEIGHT.mark,
      born: 0,
      text: m.name,
      font: featureFont(fonts, "mark", featureSize("mark", near)),
      rgb: featureRgb(draw, "mark"),
      alpha: 0.9,
      anchor: [m.x, m.y],
      owner: id,
      place: { form: "beside", box },
    });
  }
}

/** A fort's name is one more mark, lettered after every other name and only where there is room. */
export function fortCandidates(draw: LandDraw, marks: readonly { box: Box; owner: string }[]): LandCandidate[] {
  const near = nearness(draw);
  const boxes = new Map(marks.map((m) => [m.owner, m.box]));
  const out: LandCandidate[] = [];
  for (const fort of fortsShown(draw)) {
    const box = boxes.get(`fort:${fort.id}`);
    if (!box) continue;
    out.push({
      id: `mark:fort:${fort.id}`,
      kind: "mark",
      weight: WEIGHT.fort,
      born: fort.born,
      text: fort.name,
      font: featureFont(draw.fonts, "mark", featureSize("mark", near)),
      rgb: featureRgb(draw, "mark"),
      alpha: 0.9,
      anchor: [fort.x, fort.y],
      owner: `fort:${fort.id}`,
      small: true,
      place: { form: "beside", box },
    });
  }
  return out.sort(byTurn);
}

/** The greater first, then the older, then by id; bounded, so a crowded view stays cheap. */
export const byTurn = (a: LandCandidate, b: LandCandidate): number =>
  b.weight - a.weight || a.born - b.born || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function landCandidates(draw: LandDraw, symbols: ReadonlyMap<string, Box>): Candidates {
  const near = nearness(draw);
  const list: LandCandidate[] = [];
  const tooSmall: string[] = [];
  places(draw, near, list);
  hamlets(draw, near, list);
  if (draw.options.zoning !== "off") realms(draw, list, tooSmall);
  features(draw, near, list);
  rivers(draw, near, list);
  lakes(draw, near, list);
  marks(draw, near, symbols, list);
  return { list: list.sort(byTurn).slice(0, MOST_CANDIDATES), tooSmall };
}
