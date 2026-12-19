/*
 * Where each pin's name plate sits (#1456). A pure function of the pins' sheet positions, the boxes to keep clear
 * of (the title plate, scale bar and compass) and the sheet: a plate is moved clear of the other pins and of the
 * furniture and is never left off the sheet, while the marker stays on the point the DM put it. No randomness, so
 * the same pins give the same plates; a later round that lets a pin be dragged calls this again with the new point.
 */
import { pinGeometry } from "@/mapwright/lib/ink/furnitureStandins";
import type { Box, TextMeasurer, FontSpec } from "@/mapwright/lib/ink/types";
import type { InkPin } from "@/mapwright/public/ink";

export interface PinAt {
  pin: InkPin;
  x: number;
  y: number;
}

export interface PlacedPin extends PinAt {
  /** How far the name plate moved from straight above the marker. */
  dx: number;
  dy: number;
}

/** The ruled border takes this much of every edge. */
const MARGIN = 24;
const STEP = 40;
const SIDEWAYS = 6;
/** Plate heights tried: straight above, a row higher, two rows higher, then below the point. */
const LIFTS = [0, -24, -48, 58];

function overlap(a: Box, b: Box): number {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Candidate shifts, nearest first: straight, then alternately right and left, row by row. */
function candidates(): { dx: number; dy: number }[] {
  const out: { dx: number; dy: number }[] = [];
  for (const dy of LIFTS) {
    out.push({ dx: 0, dy });
    for (let k = 1; k <= SIDEWAYS; k++) out.push({ dx: k * STEP, dy }, { dx: -k * STEP, dy });
  }
  return out;
}
const TRIES = candidates();

/** Each pin with the shift that keeps its plate on the sheet and off the furniture and the pins before it. */
export function placePins(
  pins: readonly PinAt[],
  avoid: readonly Box[],
  bounds: { width: number; height: number },
  font: FontSpec,
  measure: TextMeasurer,
): PlacedPin[] {
  const taken: Box[] = [];
  return pins.map((at) => {
    const { marker, plate } = pinGeometry(at.pin, at.x, at.y, font, measure);
    const room = { x0: MARGIN, y0: MARGIN, x1: bounds.width - MARGIN, y1: bounds.height - MARGIN };
    let best = { dx: 0, dy: 0, cost: Number.POSITIVE_INFINITY };
    for (const shift of TRIES) {
      // Pulled back inside the sheet; a plate wider than the sheet is centred on it.
      const width = plate.x1 - plate.x0;
      const x0 = width > room.x1 - room.x0 ? (room.x0 + room.x1 - width) / 2 : Math.min(Math.max(plate.x0 + shift.dx, room.x0), room.x1 - width);
      const dx = x0 - plate.x0;
      const dy = Math.min(Math.max(plate.y0 + shift.dy, room.y0), room.y1 - (plate.y1 - plate.y0)) - plate.y0;
      const box = { x0: plate.x0 + dx, y0: plate.y0 + dy, x1: plate.x1 + dx, y1: plate.y1 + dy };
      const cost = [...avoid, ...taken].reduce((sum, other) => sum + overlap(box, other), 0);
      if (cost < best.cost) best = { dx, dy, cost };
      if (cost === 0) break;
    }
    taken.push(marker, {
      x0: plate.x0 + best.dx,
      y0: plate.y0 + best.dy,
      x1: plate.x1 + best.dx,
      y1: plate.y1 + best.dy,
    });
    return { ...at, dx: best.dx, dy: best.dy };
  });
}
