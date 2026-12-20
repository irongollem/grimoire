/*
 * Worked ground round every village and hamlet that stands on good ground: tilled patches near, pasture beyond, in the
 * settlement's own field direction. How many a place has grows with its tier and its age; how many are shown grows as
 * the view narrows, patch by patch in a fixed order, so a patch shown at a width is shown at every narrower one.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { BIOME_INDEX } from "@/mapwright/lib/land/biome";
import { inLake } from "@/mapwright/lib/land/lakes";
import { lockedHeight } from "@/mapwright/lib/land/detailCoast";
import { densityAt, DETAIL_LOD, FIELDS_FULL, FIELDS_WIDTH } from "@/mapwright/lib/land/detailParams";
import type { LandGround } from "@/mapwright/lib/land/ground";
import { regionShape, type RegionShape } from "@/mapwright/lib/land/regionShape";
import { direction } from "@/mapwright/lib/trig";
import type { LandField, LandModel, LandSettlement } from "@/mapwright/public/land";
import type { Point, Rect, Seed } from "@/mapwright/public/types";

const PLAN = stage("land.field.plan");
const SHAPE = stage("land.field.shape");

/** Patches a village and a town have before their age adds more. */
const PATCHES_OF_VILLAGE = 2;
const PATCHES_OF_TOWN = 4;
/** More patches for the oldest places, fewer for the newest. */
const AGE_PATCHES = 3;
/** Metres from the settlement to the first patch and between rings. */
const FIRST_RING = 500;
const RING_STEP = 380;
/** Half the patch's sides, metres, before the draw adds up to as much again. */
const HALF_LONG = 240;
const HALF_SHORT = 160;
/** From this patch on (as a share of a settlement's patches) the patch is pasture, and larger. */
const PASTURE_FROM = 0.55;
const PASTURE_GROWTH = 1.5;
/** How far a corner strays from the rectangle, as a share of its sides. */
const CORNER_STRAY = 0.16;
/** Ridge above which ground is too steep to plough. */
const STEEP = 0.15;
/** A field is first worked this long after its settlement. */
const FIELD_LAG = 0.02;

const GOOD = new Set([BIOME_INDEX.grass, BIOME_INDEX.steppe, BIOME_INDEX.savanna]);

/** Whether ground can be worked: land (by the base's coast), open, not steep, and a biome that grows crops or grass. */
export function good(shape: RegionShape, ground: LandGround, x: number, y: number): boolean {
  const s = ground.sample(x, y, DETAIL_LOD);
  return lockedHeight(shape.height(x, y), s.height) > 0 && s.ridge < STEEP && s.cover === 0 && GOOD.has(s.biome);
}

export function fieldsOf(
  model: LandModel,
  ground: LandGround,
  hamlets: readonly LandSettlement[],
  width: number,
  rect: Rect,
  seed: Seed,
): LandField[] {
  const shown = densityAt(width, FIELDS_WIDTH, FIELDS_FULL);
  if (shown <= 0) return [];
  const room = FIRST_RING + 8 * RING_STEP;
  const owners = [...model.settlements, ...hamlets].filter(
    (s) => s.tier <= 1 && s.x > rect.x0 - room && s.x < rect.x1 + room && s.y > rect.y0 - room && s.y < rect.y1 + room,
  );
  const out: LandField[] = [];
  const shape = regionShape(model);
  for (const owner of owners) {
    // The hash wants whole numbers: a settlement's own position, rounded to the metre.
    const rx = Math.round(owner.x);
    const ry = Math.round(owner.y);
    const count = (owner.tier === 0 ? PATCHES_OF_VILLAGE : PATCHES_OF_TOWN) + Math.round(AGE_PATCHES * (1 - owner.born));
    const [ux, uy] = direction(rand01(seed, PLAN, rx, ry, 0) * Math.PI);
    for (let k = 0; k < Math.ceil(count * shown); k++) {
      const pasture = k >= PASTURE_FROM * count;
      const ring = FIRST_RING + RING_STEP * Math.floor(k / 3);
      const [dx, dy] = direction(((k % 3) + rand01(seed, PLAN, rx, ry, 1 + k)) * ((2 * Math.PI) / 3));
      const cx = owner.x + dx * ring;
      const cy = owner.y + dy * ring;
      if (!good(shape, ground, cx, cy) || inLake(model.lakes, cx, cy)) continue;
      const grow = pasture ? PASTURE_GROWTH : 1;
      const long = (HALF_LONG + HALF_LONG * rand01(seed, SHAPE, rx, ry, k)) * grow;
      const short = (HALF_SHORT + HALF_SHORT * rand01(seed, SHAPE, rx, ry, 100 + k)) * grow;
      const corners: Point[] = [];
      for (const [sa, sb] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const a = sa * long * (1 + CORNER_STRAY * (rand01(seed, SHAPE, rx, ry, 200 + 8 * k + corners.length) - 0.5));
        const b = sb * short * (1 + CORNER_STRAY * (rand01(seed, SHAPE, rx, ry, 300 + 8 * k + corners.length) - 0.5));
        corners.push([cx + a * ux - b * uy, cy + a * uy + b * ux]);
      }
      out.push({
        of: owner.id,
        kind: pasture ? "pasture" : "tilled",
        ring: corners,
        born: Math.min(1, owner.born + FIELD_LAG),
      });
    }
  }
  return out;
}
