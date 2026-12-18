/*
 * The sheet's furniture (#1456): the ruled border, the title cartouche, the scale bar and the compass, plus the
 * pin and tree stamps. The one facade over the stand-in art; nothing else draws any of these.
 */
import {
  COMPASS_RADIUS,
  compassRose,
  doubleRule,
  fillRect,
  lettering,
  pinStamp,
  scaleBar,
  textWidth,
  treeStamp,
} from "@/mapwright/lib/ink/furnitureStandins";
import { FRAME_INSET, FRAME_STRIP, cultureBorder, culturePlateRule } from "@/mapwright/lib/ink/furnitureCultureFrames";
import { cultureCompass, cultureScaleBar } from "@/mapwright/lib/ink/furnitureCultureMarks";
import { capHeight, type FontSet } from "@/mapwright/lib/ink/fonts";
import { placePins } from "@/mapwright/lib/ink/furniturePins";
import { PIGMENTS } from "@/mapwright/lib/ink/palette";
import { firstGrapheme, graphemes } from "@/mapwright/lib/ink/text";
import type { Box, FontSpec, Furniture, Sheet, TextMeasurer, TitleBlock } from "@/mapwright/lib/ink/types";
import type { Culture, MapUnits } from "@/mapwright/public/ink";
import type { Seed } from "@/mapwright/public/types";

const PLATE_INSET = 28;
const PLATE_PAD = 20;
const PLATE_MIN = 310;
/** A longer title is set smaller rather than covering the town. */
const TITLE_MAX = 640;
/** The plate never grows past this, so a long date or subtitle cannot run it over the town or off the sheet. */
const PLATE_MAX = 720;
/** A line is set no smaller than this fraction of its size; past that its end is cut with dots. */
const SMALLEST = 0.6;
/** Outer and inner rule of the sheet, units in from the edge. */
const BORDER = { inset: 9, gap: 4.5, strip: 20 };
const SCALE = { x: 34, up: 40, height: 7.5, longest: 430 };
const METRES_PER_FOOT = 0.3048;

/** A land's bar counts miles where a town's counts feet, and kilometres where it counts metres. */
export type ScaleUnits = MapUnits | "miles" | "kilometres";
const METRES_PER_UNIT: Record<ScaleUnits, number> = { feet: METRES_PER_FOOT, metres: 1, miles: 1609.344, kilometres: 1000 };

const ROUND: Record<ScaleUnits, readonly number[]> = {
  feet: [5, 10, 20, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000],
  metres: [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000],
  miles: [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500],
  kilometres: [1, 2, 5, 10, 20, 50, 100, 200, 500],
};

/** 1234567 as "1,234,567", the same on every machine. */
export function grouped(n: number): string {
  const digits = String(Math.round(n));
  let out = digits.slice(-3);
  for (let end = digits.length - 3; end > 0; end -= 3) out = `${digits.slice(Math.max(0, end - 3), end)},${out}`;
  return out;
}

/**
 * The longest round distance whose bar still fits, and that bar's length in units at `k` units per metre. A town
 * so small on the sheet that even the shortest round distance overruns has no bar: it is better left off than
 * drawn across the map.
 */
export function scaleFor(k: number, units: ScaleUnits): { value: number; length: number } | null {
  const unit = METRES_PER_UNIT[units];
  const fits = ROUND[units].filter((v) => v * unit * k <= SCALE.longest);
  const value = fits[fits.length - 1];
  return value === undefined ? null : { value, length: value * unit * k };
}

interface Run {
  text: string;
  font: FontSpec;
  x: number;
  baseline: number;
  rubric: boolean;
  scale: number;
}

interface Plan {
  culture: Culture;
  seed: Seed;
  width: number;
  height: number;
  borderWidths: readonly [number, number];
  plateWidths: readonly [number, number];
  plate: Box;
  titles: Run[];
  scale: { length: number; y: number; runs: Run[]; backing: Box } | null;
  compass: { x: number; y: number; north: Run };
  measure: TextMeasurer;
}

/** `text` cut by graphemes, with dots, until it takes no more than `room` units at `scale`. */
function shortened(text: string, font: FontSpec, measure: TextMeasurer, room: number, scale: number): string {
  const parts = graphemes(text);
  while (parts.length > 1 && textWidth(`${parts.join("").trimEnd()}...`, font, measure) * scale > room) parts.pop();
  return `${parts.join("").trimEnd()}...`;
}

/** A line of the plate: shrunk to fit `room`, no further than SMALLEST, and cut with dots beyond that. */
function fitted(text: string, font: FontSpec, measure: TextMeasurer, room: number): { text: string; scale: number } {
  const scale = Math.min(1, room / textWidth(text, font, measure));
  if (scale >= SMALLEST) return { text, scale };
  return { text: shortened(text, font, measure, room, SMALLEST), scale: SMALLEST };
}

function titleRuns(title: TitleBlock, fonts: FontSet, measure: TextMeasurer): { runs: Run[]; plate: Box } {
  const printed = (text: string, font: FontSpec) => (font.caps ? text.toUpperCase() : text);
  const name = printed(title.name, fonts.title);
  const initial = fonts.initial ? firstGrapheme(name) : "";
  const initialWidth = fonts.initial ? textWidth(initial, fonts.initial, measure) + 1 : 0;
  const room = Math.min(TITLE_MAX, PLATE_MAX - 2 * PLATE_PAD);
  // A longer title is set smaller, and past SMALLEST its end is cut.
  const whole = name.slice(initial.length);
  const wholeFit = Math.min(1, room / (initialWidth + textWidth(whole, fonts.title, measure)));
  const rest =
    wholeFit >= SMALLEST ? whole : shortened(whole, fonts.title, measure, room / SMALLEST - initialWidth, 1);
  const fit = Math.min(1, room / (initialWidth + textWidth(rest, fonts.title, measure)));

  const band = title.band.slice(0, 1).toUpperCase() + title.band.slice(1);
  const souls = `${grouped(title.souls)} souls`;
  // Print sets the line as a heading; a written hand says it as a sentence. A land has no souls to count.
  const plain = title.band === "land" ? "" : title.band;
  const sentence =
    title.band === "land"
      ? fonts.subtitle.caps
        ? "Land  ·  its realms, roads and rivers"
        : "A land of realms, roads and rivers"
      : title.decline === "ruined"
        ? `Ruins of a ${plain}`
        : title.decline === "abandoned"
          ? `Abandoned ${plain}`
          : title.decline === "waning"
            ? fonts.subtitle.caps
              ? `${band}  ·  about ${souls}`
              : `${band} of about ${souls}`
            : fonts.subtitle.caps
              ? `${band}  ·  ${souls}`
              : `${band} of ${souls}`;
  const subtitle = fitted(printed(sentence, fonts.subtitle), fonts.subtitle, measure, room);
  const date = title.dateLine ? fitted(title.dateLine, fonts.date, measure, room) : null;

  const left = PLATE_INSET + PLATE_PAD;
  const top = PLATE_INSET;
  const run = (text: string, font: FontSpec, x: number, baseline: number, rubric: boolean, scale = 1): Run => ({
    text,
    font,
    x: x + (textWidth(text, font, measure) * scale) / 2,
    baseline,
    rubric,
    scale,
  });
  const runs: Run[] = [];
  if (fonts.initial) runs.push(run(initial, fonts.initial, left, top + 56, true, fit));
  if (rest) runs.push(run(rest, fonts.title, left + initialWidth * fit, top + 56, false, fit));
  runs.push(run(subtitle.text, fonts.subtitle, left, top + 82, true, subtitle.scale));
  if (date) runs.push(run(date.text, fonts.date, left, top + 104, false, date.scale));

  const widest = Math.max(...runs.map((r) => r.x + (textWidth(r.text, r.font, measure) * r.scale) / 2 - left));
  const plate = {
    x0: PLATE_INSET,
    y0: top,
    x1: PLATE_INSET + Math.min(PLATE_MAX, Math.max(PLATE_MIN, widest + 2 * PLATE_PAD)),
    y1: runs[runs.length - 1].baseline + 15,
  };
  return { runs, plate };
}

function scaleRuns(sheet: Sheet, units: ScaleUnits, fonts: FontSet, measure: TextMeasurer): (NonNullable<Plan["scale"]> & { box: Box }) | null {
  const bar = scaleFor(sheet.k, units);
  if (!bar) return null;
  const { value, length } = bar;
  const y = sheet.height - SCALE.up;
  const baseline = y - 7;
  const runs = [
    { text: "0", at: 0 },
    { text: grouped(value / 2), at: 0.5 },
    { text: `${grouped(value)} ${units}`, at: 1 },
  ].map(({ text, at }) => ({ text, font: fonts.scale, x: SCALE.x + at * length, baseline, rubric: false, scale: 1 }));
  const last = runs[runs.length - 1];
  const box = {
    x0: SCALE.x - textWidth(runs[0].text, fonts.scale, measure) / 2 - 5,
    y0: baseline - fonts.scale.size - 3,
    x1: last.x + textWidth(last.text, fonts.scale, measure) / 2 + 6,
    y1: y + SCALE.height + 5,
  };
  return { length, y, runs, backing: box, box };
}

export const proceduralFurniture: Furniture = {
  layout(sheet, title, units, fonts, measure) {
    const { width, height } = sheet;
    const { runs, plate } = titleRuns(title, fonts, measure);
    const scaled = scaleRuns(sheet, title.band === "land" ? (units === "feet" ? "miles" : "kilometres") : units, fonts, measure);
    const { box: scaleBox, ...scale } = scaled ?? { box: null };
    const x = width - 70;
    const y = height - 76;
    const north: Run = { text: "N", font: fonts.north, x, baseline: y - COMPASS_RADIUS - 6 + capHeight(fonts.north) / 2 - 3, rubric: false, scale: 1 };

    const plan: Plan = {
      culture: fonts.culture,
      seed: sheet.seed,
      width,
      height,
      borderWidths: [sheet.weight(3), sheet.weight(0)],
      plateWidths: [sheet.weight(2), sheet.weight(0)],
      plate,
      titles: runs,
      scale: scaled ? scale as NonNullable<Plan["scale"]> : null,
      compass: { x, y, north },
      measure,
    };
    const strip = fonts.culture === "human" ? BORDER.strip : FRAME_STRIP;
    const boxes: Box[] = [
      // Room for the rules running past the plate's corners.
      { x0: plate.x0 - 8, y0: plate.y0 - 8, x1: plate.x1 + 8, y1: plate.y1 + 8 },
      ...(scaleBox ? [scaleBox] : []),
      { x0: x - COMPASS_RADIUS - 2, y0: y - COMPASS_RADIUS - 9 - fonts.north.size, x1: x + COMPASS_RADIUS + 2, y1: y + COMPASS_RADIUS + 2 },
      { x0: 0, y0: 0, x1: width, y1: strip },
      { x0: 0, y0: height - strip, x1: width, y1: height },
      { x0: 0, y0: 0, x1: strip, y1: height },
      { x0: width - strip, y0: 0, x1: width, y1: height },
    ];
    return { boxes, plan };
  },

  draw(sink, opaque, hand, _pen, rubric = PIGMENTS.rubric, green = null) {
    const plan = opaque as Plan;
    const write = (run: Run) =>
      lettering(
        sink,
        "furniture",
        run.text,
        run.font,
        run.x,
        run.baseline,
        run.rubric ? rubric : hand.ink,
        run.rubric ? 1 : hand.inkAlpha,
        plan.measure,
        run.scale,
      );

    const { gap } = BORDER;
    const { culture } = plan;
    const inset = culture === "human" ? BORDER.inset : FRAME_INSET;
    const sheetBox = { x0: inset, y0: inset, x1: plan.width - inset, y1: plan.height - inset };
    if (culture === "human") doubleRule(sink, sheetBox, gap, plan.borderWidths, hand, plan.seed, 0);
    else cultureBorder(sink, culture, sheetBox, plan.borderWidths, hand, plan.seed, rubric, green);

    fillRect(sink, "furniture", plan.plate, hand.paperRgb, 0.96);
    if (culture === "human") doubleRule(sink, plan.plate, 3.5, plan.plateWidths, hand, plan.seed, 100);
    else culturePlateRule(sink, culture, plan.plate, plan.plateWidths, hand, plan.seed, rubric);
    plan.titles.forEach(write);

    if (plan.scale) {
      fillRect(sink, "furniture", plan.scale.backing, hand.paperRgb, 0.72);
      if (culture === "human") scaleBar(sink, SCALE.x, plan.scale.y, plan.scale.length, SCALE.height, hand);
      else cultureScaleBar(sink, culture, SCALE.x, plan.scale.y, plan.scale.length, SCALE.height, hand);
      plan.scale.runs.forEach(write);
    }

    if (culture === "human") compassRose(sink, plan.compass.x, plan.compass.y, hand, rubric);
    else cultureCompass(sink, culture, plan.compass.x, plan.compass.y, hand, rubric);
    write(plan.compass.north);
  },

  tree: treeStamp,

  pins(sink, pins, avoid, bounds, fonts, measure, tones) {
    return placePins(pins, avoid, bounds, fonts.pin, measure).flatMap(({ pin, x, y, dx, dy }) =>
      pinStamp(sink, pin, x, y, fonts.pin, measure, { dx, dy }, tones, fonts.culture),
    );
  },
};
