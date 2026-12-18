/*
 * Who settles where: the pins first (they stand exactly where they were put), then the capital, the cities, the towns
 * and the villages by tiers, best sites first, each keeping its distance from every place already founded. The counts
 * are the canvas's at the default landmass and scale with the land's area; a position hash breaks ties and dates each
 * place (the capital earliest, then cities, towns, villages), so a land founded in order reads as one grown.
 */
import { rand01 } from "@/mapwright/lib/hash";
import { latticeOf, nodeOf, nodeX, nodeY, onSheet } from "@/mapwright/lib/land/nodes";
import { placeName } from "@/mapwright/lib/land/names";
import { candidatesOf, SITE_HASH, type Candidate } from "@/mapwright/lib/land/sites";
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

function countOf(tier: Tier, scale: number, pinnedCapitals: number): number {
  if (tier.tier === 3) return pinnedCapitals > 0 || scale < 0.05 ? 0 : 1;
  const scaled = Math.round(tier.count * scale);
  // A land big enough to hold one has a city and a town, however the rounding falls.
  return tier.tier >= 1 && scale >= 0.2 ? Math.max(1, scaled) : scaled;
}

export function settle(
  grid: LandGrid,
  seed: Seed,
  riverFlow: Float32Array,
  passes: readonly LandPass[],
  pinned: readonly PinnedSettlement[],
): LandSettlement[] {
  const placed: LandSettlement[] = [];
  const taken = new Set<string>();
  const coastOf = new Map<number, boolean>();
  const candidates = candidatesOf(grid, riverFlow, passes, seed);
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
      name: placeName(seed, ix, iy, coastOf.get(node) === true, taken),
      realm: -1,
      pin: place.pin.id,
      ...(place.isolated ? { isolated: true } : {}),
      ...(place.pin.locationId ? { locationId: place.pin.locationId } : {}),
    });
  }

  const scale = landScale(grid);
  const pinnedCapitals = pinned.filter((p) => p.tier === 3).length;
  for (const tier of TIERS) {
    const want = countOf(tier, scale, pinnedCapitals);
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
        const room = other.tier === tier.tier ? tier.apart : tier.apart * 0.75;
        const dx = other.x - x;
        const dy = other.y - y;
        if (dx * dx + dy * dy < room * room) {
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
  return placed;
}
