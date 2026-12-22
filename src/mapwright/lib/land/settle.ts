/*
 * Who settles where: the pins first (they stand exactly where they were put), then the capital, the cities, the towns
 * and the villages by tiers, best sites first, each keeping its distance from every place already founded. The counts
 * are the canvas's at the default landmass and scale with the land's area; a position hash breaks ties and dates each
 * place (the capital earliest, then cities, towns, villages), so a land founded in order reads as one grown.
 */
import { NEUTRAL_DIALS, type Dials } from "@/mapwright/lib/land/params";
import { rand01 } from "@/mapwright/lib/hash";
import { isLand, latticeOf, nodeOf, nodeX, nodeY, onSheet, SHEET_INSET } from "@/mapwright/lib/land/nodes";
import { placeName } from "@/mapwright/lib/land/names";
import { candidatesOf, MOUNTAIN_RIDGE, PASS_FOOT, SITE_HASH, type Candidate } from "@/mapwright/lib/land/sites";
import type { PinnedSettlement } from "@/mapwright/lib/land/pins";
import type { LandGrid, LandPass, LandSettlement } from "@/mapwright/public/land";
import type { Seed } from "@/mapwright/public/types";

/** Land nodes on the sheet at the default landmass: what the canvas's counts are for. */
export const REFERENCE_LAND_NODES = 32000;

export interface Tier {
  tier: 0 | 1 | 2 | 3;
  /** How many at the reference land. */
  count: number;
  /** Metres between two of this tier; a place of another tier keeps three quarters of it. */
  apart: number;
  scoreWeight: number;
  hashWeight: number;
}

export const TIERS: readonly Tier[] = [
  { tier: 3, count: 1, apart: 0, scoreWeight: 1, hashWeight: 0.1 },
  { tier: 2, count: 4, apart: 94_000, scoreWeight: 1, hashWeight: 0.7 },
  { tier: 1, count: 12, apart: 43_000, scoreWeight: 0.7, hashWeight: 1.1 },
  { tier: 0, count: 66, apart: 14_500, scoreWeight: 0.3, hashWeight: 1.6 },
];

/** When a place of a tier was founded, 0..1, by its position hash. */
export function bornOf(tier: 0 | 1 | 2 | 3, hash: number): number {
  if (tier === 3) return 0.02;
  if (tier === 2) return 0.06 + 0.18 * hash;
  if (tier === 1) return 0.2 + 0.38 * hash;
  return 0.3 + 0.62 * hash;
}

/** The land nodes on the sheet: the land's area, in nodes. */
export function landNodesOf(grid: LandGrid): number {
  let land = 0;
  for (let i = 0; i < grid.cols * grid.rows; i++) if (grid.height[i] > 0 && onSheet(grid, i, 0)) land++;
  return land;
}

/** The land's size against the reference, for scaling every count. */
export function landScale(grid: LandGrid): number {
  return landNodesOf(grid) / REFERENCE_LAND_NODES;
}

/** What the pins already are: they stand for settlements of their own and come off what is invented. */
export interface Standing {
  /** Pins that stand for a capital (tier 3), a city (tier 2) and a place of the campaign (a child, tier 1). */
  capitals: number;
  cities: number;
  children: number;
}

/**
 * How many of a tier are invented at the land's size and the Settled dial. The capital stays one however many people
 * there are. A land big enough to hold one has a city and a town, however the rounding falls (at the default people
 * the product is exact, so the counts are today's). The pins that stand for a city or a place of the campaign come
 * off their own tier, and the places beyond the towns off the villages: the campaign's children first.
 */
function countOf(tier: Tier, scale: number, standing: Standing, dials: Dials): number {
  if (tier.tier === 3) return standing.capitals > 0 || scale < 0.05 ? 0 : 1;
  const fresh = (t: Tier): number => {
    const scaled = Math.round(t.count * scale * dials.people);
    return t.tier >= 1 && scale >= 0.2 ? Math.max(1, scaled) : scaled;
  };
  if (tier.tier === 2) return Math.max(0, fresh(tier) - standing.cities);
  const towns = TIERS[2];
  if (tier.tier === 1) return Math.max(0, fresh(tier) - standing.children);
  return Math.max(0, fresh(tier) - Math.max(0, standing.children - fresh(towns)));
}

/** The most places founded at passes, and the room one keeps from a place already there (its relaxed floor is one node). */
const PASS_TOWNS = 3;
const PASS_ROOM = 7_250;

/**
 * A fort or a market town at the best passes (the list is deepest first): the first is a town, the others villages.
 * A pass too near a place already founded is passed over, but a land with a pass always keeps one, by relaxing the room.
 */
function passTowns(
  grid: LandGrid,
  seed: Seed,
  passes: readonly LandPass[],
  placed: readonly LandSettlement[],
  taken: Set<string>,
): LandSettlement[] {
  const founded: LandSettlement[] = [];
  /** The lowest-lying open node within `PASS_FOOT` of the pass: a fort stands in the gap's mouth, not on the crest. */
  const footOf = (pass: LandPass): number => {
    const at = nodeOf(grid, pass.x, pass.y);
    const c0 = at % grid.cols;
    const r0 = (at - c0) / grid.cols;
    let best = -1;
    for (let r = Math.max(0, r0 - PASS_FOOT); r <= Math.min(grid.rows - 1, r0 + PASS_FOOT); r++) {
      for (let c = Math.max(0, c0 - PASS_FOOT); c <= Math.min(grid.cols - 1, c0 + PASS_FOOT); c++) {
        const i = r * grid.cols + c;
        if (!isLand(grid, i) || grid.ridge[i] > MOUNTAIN_RIDGE || !onSheet(grid, i, SHEET_INSET)) continue;
        if (best < 0 || grid.ridge[i] < grid.ridge[best]) best = i;
      }
    }
    return best;
  };
  const free = (x: number, y: number, room: number): boolean =>
    [...placed, ...founded].every((o) => (o.x - x) * (o.x - x) + (o.y - y) * (o.y - y) >= room * room);
  for (const room of [PASS_ROOM, grid.step]) {
    for (const pass of passes) {
      if (founded.length >= (room === PASS_ROOM ? PASS_TOWNS : 1)) break;
      const node = footOf(pass);
      if (node < 0) continue;
      const x = nodeX(grid, node);
      const y = nodeY(grid, node);
      if (!free(x, y, room)) continue;
      const [ix, iy] = latticeOf(grid, node);
      const tier = founded.length === 0 ? 1 : 0;
      founded.push({
        id: `s-${ix}-${iy}`,
        x,
        y,
        tier,
        born: bornOf(tier, rand01(seed, SITE_HASH, ix, iy)),
        site: "pass",
        name: placeName(seed, ix, iy, false, taken),
        realm: -1,
      });
    }
    if (founded.length > 0) break;
  }
  return founded;
}

export function settle(
  grid: LandGrid,
  seed: Seed,
  riverFlow: Float32Array,
  passes: readonly LandPass[],
  pinned: readonly PinnedSettlement[],
  dials: Dials = NEUTRAL_DIALS,
): LandSettlement[] {
  const placed: LandSettlement[] = [];
  const taken = new Set<string>();
  const coastOf = new Map<number, boolean>();
  const candidates = candidatesOf(grid, riverFlow, passes, seed, dials);
  for (const candidate of candidates) coastOf.set(candidate.index, candidate.coast);

  // Pins first: they outrank the seed, the sliders and the brush.
  const order = [...pinned].sort((a, b) => b.tier - a.tier || (a.pin.id < b.pin.id ? -1 : a.pin.id > b.pin.id ? 1 : 0));
  for (const place of order) {
    const [ix, iy] = place.lattice;
    const node = nodeOf(grid, place.x, place.y);
    const hash = rand01(seed, SITE_HASH, ix, iy);
    placed.push({
      id: `s-pin-${place.pin.id}`,
      x: place.x,
      y: place.y,
      tier: place.tier,
      born: bornOf(place.tier, hash),
      site: "pinned",
      // A pin that stands for a child place carries that place's name: the picture never letters one it invented
      // (label code skips an empty name), so a player is not shown a place they have not been.
      name: place.pin.locationId ? "" : placeName(seed, ix, iy, coastOf.get(node) === true, taken),
      realm: -1,
      pin: place.pin.id,
      ...(place.isolated ? { isolated: true } : {}),
      ...(place.pin.locationId ? { locationId: place.pin.locationId } : {}),
    });
  }

  const scale = landScale(grid);
  const standing: Standing = {
    capitals: pinned.filter((p) => p.tier === 3).length,
    cities: pinned.filter((p) => p.tier === 2).length,
    children: pinned.filter((p) => p.tier === 1 && p.pin.locationId !== undefined).length,
  };
  // Settled thins or crowds the land: places keep a little more or less room, by the square root of how many there are.
  const room = Math.sqrt(dials.people);
  for (const tier of TIERS) {
    const want = countOf(tier, scale, standing, dials);
    if (want === 0) continue;
    const ranked = candidates
      .map((candidate): [number, Candidate] => [candidate.score * tier.scoreWeight + candidate.hash * tier.hashWeight, candidate])
      .sort((a, b) => b[0] - a[0] || a[1].index - b[1].index);
    let got = 0;
    for (const [, candidate] of ranked) {
      if (got >= want) break;
      const x = nodeX(grid, candidate.index);
      const y = nodeY(grid, candidate.index);
      let clear = true;
      for (const other of placed) {
        const apart = (other.tier === tier.tier ? tier.apart : tier.apart * 0.75) / room;
        const dx = other.x - x;
        const dy = other.y - y;
        if (dx * dx + dy * dy < apart * apart) {
          clear = false;
          break;
        }
      }
      if (!clear) continue;
      const [ix, iy] = latticeOf(grid, candidate.index);
      placed.push({
        id: `s-${ix}-${iy}`,
        x,
        y,
        tier: tier.tier,
        born: bornOf(tier.tier, candidate.hash),
        site: candidate.kind,
        name: placeName(seed, ix, iy, candidate.coast, taken),
        realm: -1,
      });
      got++;
    }
  }
  placed.push(...passTowns(grid, seed, passes, placed, taken));
  return placed;
}
