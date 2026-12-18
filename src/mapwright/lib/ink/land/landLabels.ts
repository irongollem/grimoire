/*
 * The lettering of a land (#1456, story 10, design 12 frames 07 and 08). Every name takes its turn, the greater
 * first (capital, cities, realms, seas, towns, ranges, rivers, woods, passes, villages, hamlets; the older before the
 * younger, then by id), and keeps the first spot that touches no other name, no symbol, nothing the furniture and the
 * pins hold and not the sheet's margin, preferring ground the stamps leave open. A name that finds no room is dropped
 * and listed; it is never set smaller. Because the order never depends on what the year added after a name, a later
 * year only claims room from the names that come after what it adds.
 */
import { boxGrid, grown, overlaps, turnedBox } from "@/mapwright/lib/ink/collide";
import { SHEET_INSET_UNITS, jittered } from "@/mapwright/lib/ink/labels";
import { CLEARANCE, nearness, peakLoad, stampLoad } from "@/mapwright/lib/ink/land/landLabelKit";
import type { StampLoad } from "@/mapwright/lib/ink/land/landLabelKit";
import { landCandidates } from "@/mapwright/lib/ink/land/landLabelCandidates";
import type { LandCandidate } from "@/mapwright/lib/ink/land/landLabelCandidates";
import { alongSpots, axisSpots, besideSpots, centredSpots } from "@/mapwright/lib/ink/land/landLabelSpots";
import type { Spots } from "@/mapwright/lib/ink/land/landLabelSpots";
import { fieldOf } from "@/mapwright/lib/ink/land/landStampKit";
import { hamletsIn } from "@/mapwright/lib/ink/land/landRegion";
import { placeSettlements, settlementBoxes } from "@/mapwright/lib/ink/land/landSettlements";
import type { LandDraw, LandLabelPart } from "@/mapwright/lib/ink/land/landTypes";
import { letter } from "@/mapwright/lib/ink/textPath";
import type { Lettering } from "@/mapwright/lib/ink/textPath";
import type { Box, PlacedLabel } from "@/mapwright/lib/ink/types";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";

/** A spot whose stamps cover no more than this is taken at once; a fuller one only if nothing opener is found (a name on stamps has its halo and its bed, so it is never refused for them). */
const OPEN_ENOUGH = 0.12;
/** The share of a realm's letters that must stand on land, and the shares of a sea's that must stand on water, tried in turn. */
const LAND_SHARE = 0.7;
const WATER_SHARES = [1];
/** Units between two range names, and between a range's name and any other: a range's name is never stacked on its neighbour's. */
const RANGE_KEEP = 24;
/** The most of a realm's lettering, on average, that may stand on mountains and hills (a letter's box of the stamp raster is 0..1 covered). */
const PEAK_SHARE = 0.08;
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

function spotsOf(c: LandCandidate, lettering: Lettering): Spots {
  const { place, font } = c;
  if (place.form === "beside") return besideSpots(place.box, lettering, font);
  if (place.form === "centred") return centredSpots(place.x, place.y, lettering, font);
  if (place.form === "axis") return axisSpots(place.x, place.y, place.axes, lettering, font);
  return alongSpots(place.lines, lettering, font);
}

type Item = { owner: string | null };

export function placeLand(
  draw: LandDraw,
  list: readonly LandCandidate[],
  obstacles: readonly Box[],
  symbols: readonly { box: Box; owner: string }[],
  load: StampLoad,
  peaks: StampLoad = () => 0,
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
    const lettering = letter(c.text, c.font, measure);
    let best: { glyphs: ReturnType<typeof jittered>; boxes: Box[]; load: number } | null = null;
    // A sea's name is first looked for wholly on the open water, then, failing that, on water for the most of it.
    for (const need of c.ground === "water" ? WATER_SHARES : [LAND_SHARE]) {
      for (const spot of spotsOf(c, lettering)) {
        if (!spot) continue;
        const glyphs = jittered(spot, c, sheet, hand);
        const boxes = glyphs.map((g) => grown(turnedBox(g.x, g.y, g.cos, g.sin, g.half * g.scale, (c.font.size / 2) * g.scale), 2.2));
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
        const covered = boxes.reduce((sum, box) => sum + load(box), 0) / boxes.length;
        if (!best || covered < best.load) best = { glyphs, boxes, load: covered };
        if (covered <= OPEN_ENOUGH) break;
      }
      if (best) break;
    }
    if (!best) {
      dropped.push(c.id);
      continue;
    }
    for (const box of best.boxes) taken.add(box, { owner: null });
    if (c.id.startsWith("feature:range:")) rangeBoxes.push(...best.boxes);
    placed.push({
      id: c.id,
      kind: c.kind,
      text: lettering.text,
      font: c.font,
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
 * zoning is not "off"; hamlet names only on a close region.
 */
export const landLabels: LandLabelPart = (draw, obstacles) => {
  const symbols = symbolsOf(draw);
  const { list, tooSmall } = landCandidates(draw, new Map(symbols.map((s) => [s.owner, s.box])));
  const { placed, dropped } = placeLand(draw, list, obstacles, symbols, stampLoad(draw), peakLoad(draw));
  return { placed, dropped: [...tooSmall, ...dropped] };
};
