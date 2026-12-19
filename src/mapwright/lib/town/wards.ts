/*
 * The wards of the town (#1456): every lot and block goes to the nearest of a few seeds, set by what stands
 * there (market, landmarks, gates, the far bank) with plain residential seeds filling the rest.
 */
import { randRange, stage } from "@/mapwright/lib/hash";
import { direction } from "@/mapwright/lib/trig";
import { pointInRing, ringCentroid } from "@/mapwright/lib/town/geom";
import { idAt, TOWN_HALF, WALL_RINGS } from "@/mapwright/lib/town/params";
import type { Frame, Ground, Nucleus } from "@/mapwright/lib/town/stageTypes";
import {
  NEVER,
  type Block,
  type Landmark,
  type LandmarkKind,
  type Lot,
  type Wall,
  type Ward,
  type WardKind,
} from "@/mapwright/public/town";
import type { Point, Seed } from "@/mapwright/public/types";

const LATTICE = stage("town.ward.lattice");

/** The lattice the wards and the quarters (settlement.ts) share. */
export const LATTICE_SPACING = 240;
const JITTER = 80;
/** Residential wards stop where the town does, and stand off the special seeds. */
const EDGE_RAW = 1.3;
const APART = 150;
export const OUTSIDE_GATE = 40;
const ACROSS_BRIDGE = 120;
/** A river between a lot and a seed counts as this many extra metres. */
const RIVER_PENALTY = 200;
const SLUM_RAW = [0.5, 0.8] as const;
const SLUM_WATER = 120;
/** The lot that makes a cluster of houses a ward. */
const WARD_LOTS = 8;

const LANDMARK_WARDS: Partial<Record<LandmarkKind, WardKind>> = {
  temple: "temple",
  keep: "castle",
  docks: "docks",
  mill: "crafts",
  guildhall: "crafts",
};

interface Seeding {
  kind: WardKind;
  at: Point;
  /** Set for the wards that are their landmark, however few live there. */
  born: number | null;
  /** A small centre takes only what stands this close to it; the other seeds reach as far as they are nearest. */
  reach?: number;
}

const distance = (a: Point, b: Point) => Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));

function suburbSeeds(frame: Frame, walls: readonly Wall[]): Seeding[] {
  const out: Seeding[] = [];
  // A drawn stretch beside a ring (ring numbers from WALL_RINGS.length) is no outer ring of its own: it is part of the
  // ring it stands in, and its gates seed the suburbs the gates it replaced did.
  const ringOf = (w: Wall) => w.follows ?? w.ring;
  const built = walls.filter((w) => w.born < NEVER && ringOf(w) < WALL_RINGS.length);
  const outermost = Math.max(...built.map(ringOf));
  for (const wall of built.filter((w) => ringOf(w) === outermost)) {
    for (const gate of wall.gates) {
      const [tx, ty] = direction(gate.angle);
      // The gate's angle runs along the wall, so out is whichever normal leads away from the centre.
      const away = -ty * (gate.at[0] - frame.centre[0]) + tx * (gate.at[1] - frame.centre[1]) < 0 ? -1 : 1;
      const at: Point = [gate.at[0] - ty * away * OUTSIDE_GATE, gate.at[1] + tx * away * OUTSIDE_GATE];
      out.push({ kind: "suburb", at, born: null });
    }
  }
  if (frame.crossing) {
    const [x, y] = frame.crossing;
    out.push({ kind: "suburb", at: [x - frame.nrm[0] * ACROSS_BRIDGE, y - frame.nrm[1] * ACROSS_BRIDGE], born: null });
  }
  return out;
}

function specialSeeds(
  frame: Frame,
  landmarks: readonly Landmark[],
  walls: readonly Wall[],
  nuclei: readonly Pick<Nucleus, "x" | "y" | "radius">[],
): Seeding[] {
  const out: Seeding[] = [{ kind: "market", at: frame.centre, born: 0 }];
  for (const landmark of landmarks) {
    const kind = LANDMARK_WARDS[landmark.kind];
    const first = Math.min(NEVER, ...landmark.stages.map((s) => s.born));
    if (!kind || first >= NEVER) continue;
    out.push({ kind, at: landmark.at, born: kind === "temple" || kind === "castle" ? first : null });
  }
  // The small centres out along the roads are districts of their own, so they get a name.
  const centres = nuclei.map(({ x, y, radius }): Seeding => ({ kind: "suburb", at: [x, y], born: null, reach: radius }));
  return [...out, ...suburbSeeds(frame, walls), ...centres];
}

/** Where the lattice's site (i, j) stands. */
export function latticeSite(seed: Seed, i: number, j: number): Point {
  return [
    i * LATTICE_SPACING + randRange(seed, LATTICE, i, j, -JITTER, JITTER),
    j * LATTICE_SPACING + randRange(seed, LATTICE, i, j, -JITTER, JITTER, 1),
  ];
}

function residentialSeeds(seed: Seed, frame: Frame, ground: Ground, special: readonly Seeding[]): Seeding[] {
  const homes: Point[] = [];
  const span = Math.ceil(TOWN_HALF / LATTICE_SPACING);
  for (let i = -span; i <= span; i++) {
    for (let j = -span; j <= span; j++) {
      const [x, y] = latticeSite(seed, i, j);
      const { x0, y0, x1, y1 } = ground.bounds;
      if (x < x0 || x > x1 || y < y0 || y > y1 || frame.sAt(x, y) > EDGE_RAW) continue;
      if (special.every((s) => distance(s.at, [x, y]) >= APART)) homes.push([x, y]);
    }
  }
  const heights = homes.map(([x, y]) => ground.height(x, y)).sort((a, b) => a - b);
  const half = Math.floor(heights.length / 2);
  const median = heights.length % 2 ? heights[half] : (heights[half - 1] + heights[half]) / 2;
  return homes.map((at): Seeding => {
    const [x, y] = at;
    const raw = frame.sAt(x, y);
    const low = raw >= SLUM_RAW[0] && raw <= SLUM_RAW[1] && ground.height(x, y) < median;
    return { kind: low && ground.waterGap(x, y) < SLUM_WATER ? "slums" : "residential", at, born: null };
  });
}

/** Code unit order, the same on every machine. */
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** A seed with the bank of the river it stands on, worked out once: every lot asks for every seed's. */
function onBank<S extends { at: Point }>(seeds: readonly S[], ground: Ground): (S & { bank: number })[] {
  return seeds.map((s) => ({ ...s, bank: ground.side(s.at[0], s.at[1]) }));
}

/** The first of the nearest, so the order of the seeds settles a tie. */
function nearest<S extends { at: Point; bank: number; reach?: number }>(seeds: readonly S[], ground: Ground, from: Point): S {
  const bank = ground.side(from[0], from[1]);
  let best = seeds[0];
  let least = Infinity;
  for (const s of seeds) {
    const away = distance(from, s.at);
    if (s.reach !== undefined && away > s.reach) continue;
    const score = away + (s.bank === bank ? 0 : RIVER_PENALTY);
    if (score < least) {
      best = s;
      least = score;
    }
  }
  return best;
}

export function assignWards(input: {
  seed: Seed;
  frame: Frame;
  ground: Ground;
  landmarks: readonly Landmark[];
  walls: readonly Wall[];
  lots: readonly Lot[];
  blocks: readonly Block[];
  lockRings: readonly Point[][];
  nuclei: readonly Pick<Nucleus, "x" | "y" | "radius">[];
}): { wards: Ward[]; lots: Lot[]; blocks: Block[] } {
  const { seed, frame, ground, landmarks, walls, lockRings } = input;
  const special = specialSeeds(frame, landmarks, walls, input.nuclei);
  const taken = new Set<string>();
  const seeds = onBank([...special, ...residentialSeeds(seed, frame, ground, special)], ground)
    .sort((a, b) => a.at[1] - b.at[1] || a.at[0] - b.at[0] || byText(a.kind, b.kind))
    .map((s) => {
      const base = idAt("w", s.at[0], s.at[1]);
      let id = base;
      for (let n = 1; taken.has(id); n++) id = `${base}_${n}`;
      taken.add(id);
      return { ...s, id };
    });

  const births = new Map<string, number[]>(seeds.map((s) => [s.id, []]));
  const lots = input.lots.map((lot): Lot => {
    const [a, b] = lot.frontage;
    const home = nearest(seeds, ground, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    births.get(home.id)?.push(lot.born);
    return { ...lot, ward: home.id };
  });

  const kept = seeds.flatMap((s) => {
    const own = [...(births.get(s.id) ?? [])].sort((a, b) => a - b);
    if (s.born === null && own.length === 0) return [];
    const born = s.born ?? (own.length >= WARD_LOTS ? own[WARD_LOTS - 1] : NEVER);
    return [{ id: s.id, kind: s.kind, at: s.at, born, bank: s.bank, reach: s.reach }];
  });

  const blocks = input.blocks.map((block): Block => {
    const at = ringCentroid(block.ring);
    return {
      ...block,
      ward: nearest(kept, ground, at).id,
      locked: lockRings.some((ring) => pointInRing(ring, at[0], at[1])),
    };
  });
  const wards = kept.map(({ id, kind, at, born }): Ward => ({ id, kind, seed: [at[0] + 0, at[1] + 0], born }));
  return { wards, lots, blocks };
}
