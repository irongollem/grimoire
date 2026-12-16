/*
 * The population clock. A house is born when the town is big enough to need it: rank the dwellings by the time
 * the town's edge reached them, and the k-th one belongs to a town of k + 1 households.
 */
import { MAX_SOULS, SOULS_PER_DWELLING, bornForPopulation } from "@/mapwright/lib/town/params";
import type { ToBorn } from "@/mapwright/lib/town/stageTypes";
import { NEVER } from "@/mapwright/public/town";

export interface Clock {
  toBorn: ToBorn;
  bornOf: ReadonlyMap<string, number>;
  /** Ascending. */
  dwellingBorn: number[];
  capacity: number;
}

export function rankClock(
  dwellings: readonly { id: string; raw: number }[],
  fixedBorn: readonly number[] = [],
): Clock {
  const ranked = [...dwellings].sort((a, b) => a.raw - b.raw || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  // Locked houses keep their own dates, so they take no rank, but their people still count toward the most
  // a town holds.
  const fixed = fixedBorn.filter((born) => born < NEVER);
  const births = ranked.map((_, k) =>
    (fixed.length + k + 1) * SOULS_PER_DWELLING > MAX_SOULS
      ? NEVER
      : bornForPopulation((k + 1) * SOULS_PER_DWELLING),
  );
  const dwellingBorn = [...fixed, ...births.filter((born) => born < NEVER)].sort((a, b) => a - b);

  // The first dwelling at least as late as `raw`, so that nothing is born after the first house it serves.
  const toBorn: ToBorn = (raw) => {
    let low = 0;
    let high = ranked.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (ranked[mid].raw < raw) low = mid + 1;
      else high = mid;
    }
    return low < births.length ? births[low] : NEVER;
  };

  return {
    toBorn,
    bornOf: new Map(ranked.map((dwelling, k) => [dwelling.id, births[k]])),
    dwellingBorn,
    capacity: Math.round(dwellingBorn.length * SOULS_PER_DWELLING),
  };
}
