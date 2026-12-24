/*
 * The lettering of a land (#1456, story 10, design 12 frames 07 and 08). Every name takes its turn, the greater
 * first (capital, cities, realms, seas, towns, ranges, rivers, woods, passes, villages, hamlets; the older before the
 * younger, then by id), and keeps the first spot that touches no other name, no symbol, nothing the furniture and the
 * pins hold and not the sheet's margin, preferring ground the stamps leave open. A name that finds no room is dropped
 * and listed; it is never set smaller, save a realm's (see `settings`). Because the order never depends on what the year added after a name, a later
 * year only claims room from the names that come after what it adds.
 */
import { boxGrid, grown, overlaps, turnedBox } from "@/mapwright/lib/ink/collide";
import { SHEET_INSET_UNITS, jittered } from "@/mapwright/lib/ink/labels";
import { CLEARANCE, nearness, peakLoad, stampLoad } from "@/mapwright/lib/ink/land/landLabelKit";
import type { StampLoad } from "@/mapwright/lib/ink/land/landLabelKit";
import { REALM_LEAST, fortCandidates, landCandidates } from "@/mapwright/lib/ink/land/landLabelCandidates";
import type { LandCandidate } from "@/mapwright/lib/ink/land/landLabelCandidates";
import { afieldSpots, alongSpots, axisSpots, besideSpots, centredSpots } from "@/mapwright/lib/ink/land/landLabelSpots";
import type { Spots } from "@/mapwright/lib/ink/land/landLabelSpots";
import { fieldOf } from "@/mapwright/lib/ink/land/landStampKit";
import { hamletsIn } from "@/mapwright/lib/ink/land/landRegion";
import { mountainBoxes } from "@/mapwright/lib/ink/land/landMountains";
import { fortBox, placeForts, placeSettlements, settlementBoxes } from "@/mapwright/lib/ink/land/landSettlements";
import type { LandDraw, LandLabelPart } from "@/mapwright/lib/ink/land/landTypes";
import { MOST_PATCHES, patchNames } from "@/mapwright/lib/ink/paintedNames";
import { letter } from "@/mapwright/lib/ink/textPath";
import type { Lettering } from "@/mapwright/lib/ink/textPath";
import type { Box, FontSpec, PlacedLabel } from "@/mapwright/lib/ink/types";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { nameKey, nameKeys } from "@/mapwright/public/nameKey";

/** A spot whose stamps cover no more than this is taken at once; a fuller one only if nothing opener is found (a name on stamps has its halo and its bed, so it is never refused for them). */
const OPEN_ENOUGH = 0.12;
/** The share of a realm's letters that must stand on land, and the shares of a sea's that must stand on water, tried in turn. */
const LAND_SHARE = 0.7;
const WATER_SHARES = [1];
/** Units between two range names, and between a range's name and any other: a range's name is never stacked on its neighbour's. */
const RANGE_KEEP = 24;
/** The most of a realm's lettering, on average, that may stand on mountains and hills (a letter's box of the stamp raster is 0..1 covered). */
const PEAK_SHARE = 0.08;
/** The share of a realm's letters that must stand in its own land when its name is moved far to clear the mountains. */
const HOME_SHARE = 0.4;
/** Canvas units of nearness (1 is the whole land) from which a view is a region's: about 230 km across and narrower. */
export const REGIONAL = 2.5;
/** Share of a river's letters' height the letters keep from its line, besides the ink's own half width. */
const RIVER_KEEP = 0.35;

/**
 * Every symbol the sheet holds, with the name of what it marks: the places, the passes and ruins, the hamlets.
 * `settlementBoxes` lists them in this order, so the owners are read off it by position.
 */
export function symbolsOf(draw: LandDraw): { box: Box; owner: string }[] {
  const boxes = settlementBoxes(draw);
  const { sheet, model } = draw;
  const owners = placeSettlements(draw).map((p) => `place:${p.s.id}`);
  const marks = [
    ...model.passes.map((m, i) => ({ m, owner: `pass:${i}` })),
    ...model.ruins.map((m, i) => ({ m, owner: `ruin:${i}` })),
  ];
  for (const { m, owner } of marks) if (sheet.visible(m.x, m.y, 20 / sheet.k)) owners.push(owner);
  for (const h of hamletsIn(draw)) owners.push(`place:${h.id}`);
  return boxes.map((box, i) => ({ box, owner: owners[i] ?? "" }));
}

/** A realm's name that lies across mountains at its full size is tried again at these shares of it. */
const REALM_SHRINK = [1, 0.82, 0.68, 0.55] as const;

/** A name cut in two at the space nearest its middle; null with no space. */
function halved(text: string): [string, string] | null {
  let at = -1;
  for (let i = text.indexOf(" "); i >= 0; i = text.indexOf(" ", i + 1)) if (at < 0 || Math.abs(2 * i - text.length) < Math.abs(2 * at - text.length)) at = i;
  return at < 0 ? null : [text.slice(0, at), text.slice(at + 1)];
}

/**
 * The ways a name may be set, the best first. Most have one. A realm's that lies across mountains is tried in two
 * lines, then smaller, never under the least size.
 */
function* settings(c: LandCandidate, measure: LandDraw["measure"]): Generator<{ font: FontSpec; lines: Lettering[] }> {
  const halves = c.kind === "realm" ? halved(c.text) : null;
  for (const share of c.kind === "realm" ? REALM_SHRINK : ([1] as const)) {
    const font = share === 1 ? c.font : { ...c.font, size: c.font.size * share };
    if (share < 1 && font.size < REALM_LEAST) return;
    yield { font, lines: [letter(c.text, font, measure)] };
    if (halves) yield { font, lines: halves.map((half) => letter(half, font, measure)) };
  }
}

/** A setting's spots, and for a realm's name the far ones after them (`far` marks those). */
function* spotsOf(c: LandCandidate, font: FontSpec, lines: readonly Lettering[]): Generator<{ spot: ReturnType<Spots["next"]>["value"]; far: boolean }> {
  const { place } = c;
  if (place.form === "axis") {
    for (const spot of axisSpots(place.x, place.y, place.axes, lines, font)) yield { spot, far: false };
    if (c.kind === "realm") for (const spot of afieldSpots(place.x, place.y, place.axes, lines, font)) yield { spot, far: true };
    return;
  }
  const spots =
    place.form === "beside" ? besideSpots(place.box, lines[0], font) : place.form === "centred" ? centredSpots(place.x, place.y, lines[0], font) : alongSpots(place.lines, lines[0], font);
  for (const spot of spots) yield { spot, far: false };
}

type Item = { owner: string | null };

export function placeLand(
  draw: LandDraw,
  list: readonly LandCandidate[],
  obstacles: readonly Box[],
  symbols: readonly { box: Box; owner: string }[],
  load: StampLoad,
  peaks: StampLoad = () => 0,
  mountains: readonly Box[] = [],
): { placed: PlacedLabel[]; dropped: string[] } {
  const { sheet, measure, hand } = draw;
  const taken = boxGrid<Item>();
  for (const box of obstacles) taken.add(box, { owner: null });
  for (const { box, owner } of symbols) taken.add(box, { owner });
  const inside = grown({ x0: 0, y0: 0, x1: sheet.width, y1: sheet.height }, -SHEET_INSET_UNITS);
  const free = (box: Box, owner: string | null): boolean => {
    if (box.x0 < inside.x0 || box.y0 < inside.y0 || box.x1 > inside.x1 || box.y1 > inside.y1) return false;
    const room = grown(box, CLEARANCE);
    return taken.hits(room).every((other) => other.owner !== null && other.owner === owner);
  };

  const stamps = boxGrid<Box>();
  for (const box of mountains) stamps.add(box, box);
  /** How many mountain and hill stamps a name's letters lie across. */
  const crossed = (boxes: readonly Box[]): number => new Set(boxes.flatMap((box) => stamps.hits(box))).size;
  /** The share of the letters whose middle stands in the realm `id` names. */
  const homeShare = (glyphs: readonly { x: number; y: number }[], id: string): number => {
    const { grid } = draw.model;
    const realm = Number(id.slice("realm:".length));
    const at = (g: { x: number; y: number }) => {
      const col = Math.round((sheet.view.cx + (g.x - sheet.width / 2) / sheet.k) / grid.step) - grid.ix0;
      const row = Math.round((sheet.view.cy + (g.y - sheet.height / 2) / sheet.k) / grid.step) - grid.iy0;
      return col >= 0 && row >= 0 && col < grid.cols && row < grid.rows ? draw.era.realm[row * grid.cols + col] : -1;
    };
    return glyphs.filter((g) => at(g) === realm).length / glyphs.length;
  };

  const ground = fieldOf(draw);
  /** The share of the letters whose middle stands on land; what is off the land's sheet is sea. */
  const landShare = (glyphs: readonly { x: number; y: number }[]): number =>
    glyphs.filter((g) => ground.at(sheet.view.cx + (g.x - sheet.width / 2) / sheet.k, sheet.view.cy + (g.y - sheet.height / 2) / sheet.k) && ground.height() > 0).length / glyphs.length;

  /** Whether a point of the sheet is open water. */
  const wet = (x: number, y: number): boolean => !ground.at(sheet.view.cx + (x - sheet.width / 2) / sheet.k, sheet.view.cy + (y - sheet.height / 2) / sheet.k) || ground.height() <= 0;
  /** A sea's name lies wholly on water: its middle, its corners and the middles of its edges. */
  const onWater = (box: Box): boolean => {
    const mx = (box.x0 + box.x1) / 2;
    const my = (box.y0 + box.y1) / 2;
    return [box.x0, mx, box.x1].every((x) => [box.y0, my, box.y1].every((y) => wet(x, y)));
  };
  /** The whole land keeps the lettering it was approved with; from a region's view down a realm's name keeps off the peaks. */
  const regional = nearness(draw) >= REGIONAL;
  const placed: PlacedLabel[] = [];
  const dropped: string[] = [];
  const rangeBoxes: Box[] = [];
  for (const c of list) {
    let best: { glyphs: ReturnType<typeof jittered>; boxes: Box[]; load: number; across: number; font: FontSpec } | null = null;
    for (const { font, lines } of settings(c, measure)) {
      if (best?.across === 0) break;
      // A sea's name is first looked for wholly on the open water, then, failing that, on water for the most of it.
      for (const need of c.ground === "water" ? WATER_SHARES : [LAND_SHARE]) {
        for (const { spot, far } of spotsOf(c, font, lines)) {
          // The far spots are only for a name no near spot keeps clear of the mountains.
          if (far && best?.across === 0) break;
          if (!spot) continue;
          const glyphs = jittered(spot, c, sheet, hand);
          const boxes = glyphs.map((g) => grown(turnedBox(g.x, g.y, g.cos, g.sin, g.half * g.scale, (font.size / 2) * g.scale), 2.2));
          if (!boxes.every((box) => free(box, c.owner))) continue;
          if (c.place.form === "along") {
            const keep = c.place.lines[0].halfWidth + RIVER_KEEP * c.font.size;
            const lines = c.place.lines;
            // The river's own line is never lettered over: no letter's middle is nearer to it than its ink and a margin.
            if (glyphs.some((g) => lines.some((line) => nearestOnPolyline(line.path.points, g.x, g.y).distance < keep))) continue;
          }
          if (c.ground === "water" && !boxes.every(onWater)) continue;
          if (c.kind === "feature" && c.id.startsWith("feature:range:") && rangeBoxes.some((r) => boxes.some((b) => overlaps(grown(b, RANGE_KEEP), r)))) continue;
          // A realm's name is never lettered across a range: it stands in open ground, or on a wood, but not on peaks.
          if (c.kind === "realm" && regional && boxes.reduce((sum, box) => sum + peaks(box), 0) / boxes.length > PEAK_SHARE) continue;
          if (c.ground === "land" && landShare(glyphs) < need) continue;
          if (c.ground === "water" && 1 - landShare(glyphs) < need) continue;
          if (far && homeShare(glyphs, c.id) < HOME_SHARE) continue;
          const covered = boxes.reduce((sum, box) => sum + load(box), 0) / boxes.length;
          const across = c.kind === "realm" ? crossed(boxes) : 0;
          if (!best || across < best.across || (across === best.across && covered < best.load)) best = { glyphs, boxes, load: covered, across, font };
          if (across === 0 && covered <= OPEN_ENOUGH) break;
        }
        if (best) break;
      }
    }
    if (!best) {
      dropped.push(c.id);
      continue;
    }
    for (const box of best.boxes) taken.add(box, { owner: null });
    if (c.id.startsWith("feature:range:")) rangeBoxes.push(...best.boxes);
    placed.push({
      ...(c.small && { small: c.small }),
      id: c.id,
      kind: c.kind,
      text: c.font.caps ? c.text.toUpperCase() : c.text,
      font: best.font,
      rgb: c.rgb,
      alpha: c.alpha * hand.inkAlpha,
      glyphs: best.glyphs.filter((g) => g.ch !== " ").map(({ ch, x, y, cos, sin, scale }) => ({ ch, x, y, cos, sin, scale })),
      boxes: best.boxes,
    });
  }
  return { placed, dropped };
}

/**
 * The names of a land at its year and view, clear of the furniture and pins in `obstacles`. Realm names only where the
 * zoning is not "off"; hamlet names only on a close region. The forts are fitted in after every other name, so a border
 * history never costs a village its name: a fort's own name gives way first, then its mark moves or is left out.
 */
export const landLabels: LandLabelPart = (draw, obstacles) => {
  const symbols = symbolsOf(draw);
  const { list, tooSmall } = landCandidates(draw, new Map(symbols.map((s) => [s.owner, s.box])));
  const unlettered = nameKeys(draw.options.unlettered);
  const offered = list.filter((c) => !unlettered.has(nameKey(c.text)));
  const load = stampLoad(draw);
  const peaks = peakLoad(draw);
  const mountains = mountainBoxes(draw);
  const names = placeLand(draw, offered, obstacles, symbols, load, peaks, mountains);
  const taken = names.placed.flatMap((label) => label.boxes);
  const forts = placeForts(draw, [...obstacles, ...symbols.map((s) => s.box), ...taken]);
  const marks = forts.map((spot) => ({ box: fortBox(draw, spot), owner: `fort:${spot.fort.id}` }));
  const fortNames = fortCandidates(draw, marks).filter((c) => !unlettered.has(nameKey(c.text)));
  const named = placeLand(draw, fortNames, [...obstacles, ...taken], [...symbols, ...marks], load);
  const placed = [...names.placed, ...named.placed];
  const turns = new Map(offered.map((c) => [c.id, c.patchTurn]));
  patchNames(placed, (label) => turns.get(label.id) ?? null, MOST_PATCHES.land);
  return { placed, dropped: [...tooSmall, ...names.dropped, ...named.dropped], forts };
};
