/*
 * Where the names of the pins go on the rolled map (#1456). A name is lettered at the size of the map's own ward
 * names, and no name lies over another name or over any pin's dot: the one that would is moved below, beside, or
 * stacked further off. Everything here is in the recipe's metres.
 */
import { SHEET_HEIGHT, SHEET_WIDTH } from "@/mapwright/public/ink";
import type { Point, View } from "@/mapwright/public/types";

/** Sheet units, a touch over the ward names' capitals (`lib/ink/fonts.ts`), which mixed case reads level with. */
const LABEL_UNITS = 16;
/** CSS pixels: on a phone the sheet's own size would be too small to read. */
const LEAST_PX = 9;

export function labelSize(view: View, metresPerPixel: number): number {
  return Math.max((LABEL_UNITS * view.width) / SHEET_WIDTH, LEAST_PX * metresPerPixel);
}

/** An estimate in ems of a bold sans line, on the wide side: the pill round it may be loose, never tight. */
function emsOf(text: string): number {
  let ems = 0;
  for (const c of text) ems += /[ijlI.,:;'’! ]/.test(c) ? 0.32 : /[mwMW]/.test(c) ? 0.9 : /[A-Z]/.test(c) ? 0.72 : 0.58;
  return ems;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PinMark {
  id: string;
  name: string;
  at: Point;
  /** The dot's radius, outline included. */
  radius: number;
}

export interface PinLabel extends Box {
  /** Moved off the dot, so a line is needed to say whose name it is. */
  led: boolean;
}

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

function coversDot(box: Box, { at: [x, y], radius }: PinMark): boolean {
  const dx = x - Math.max(box.x, Math.min(x, box.x + box.width));
  const dy = y - Math.max(box.y, Math.min(y, box.y + box.height));
  return dx * dx + dy * dy < radius * radius;
}

/**
 * One box for each pin's name, by pin id. `pins` is in order of precedence: an earlier name gets the better spot.
 * A spot on the sheet is preferred; a name leaves the sheet before it covers anything.
 */
export function layoutPinLabels(pins: readonly PinMark[], size: number, view: View): Map<string, PinLabel> {
  const half = view.width / 2;
  const tall = (half * SHEET_HEIGHT) / SHEET_WIDTH;
  const onSheet = (b: Box) =>
    b.x >= view.cx - half && b.x + b.width <= view.cx + half && b.y >= view.cy - tall && b.y + b.height <= view.cy + tall;
  const placed = new Map<string, PinLabel>();
  const free = (b: Box) => !pins.some((pin) => coversDot(b, pin)) && ![...placed.values()].some((o) => overlaps(b, o));

  for (const pin of pins) {
    const [x, y] = pin.at;
    const width = (emsOf(pin.name) + 0.9) * size;
    const height = 1.4 * size;
    const gap = pin.radius + size * 0.2;
    const box = (left: number, top: number, led: boolean): PinLabel => ({ x: left, y: top, width, height, led });
    const spots = [
      box(x - width / 2, y - gap - height, false),
      box(x - width / 2, y + gap, false),
      box(x + gap, y - height / 2, false),
      box(x - gap - width, y - height / 2, false),
    ];
    // Far enough up and down that some level is clear of every other name and dot.
    for (let level = 1; level <= 3 * pins.length + 3; level++) {
      const step = level * (height + size * 0.1);
      spots.push(box(x - width / 2, y - gap - height - step, true), box(x - width / 2, y + gap + step, true));
    }
    placed.set(pin.id, spots.find((b) => free(b) && onSheet(b)) ?? spots.find(free) ?? spots[0]);
  }
  return placed;
}
