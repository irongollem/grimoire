/*
 * A river through its lakes: a stream that ends in a lake goes on in the one that leaves it, by the greatest of the
 * lake's inflows. The drainage keeps each reach as its own line; the naming and the lettering read them as one river.
 */
import type { LandRiver } from "@/mapwright/public/land";

/** The reaches of each river, listed from where it starts downwards, by index in `rivers`; brooks are in none. */
export function stemsOf(rivers: readonly LandRiver[]): number[][] {
  const leaving = new Map<string, number>();
  rivers.forEach((river, index) => {
    if (!river.brook && river.from !== undefined && !leaving.has(river.from)) leaving.set(river.from, index);
  });
  const carried = (index: number): number => rivers[index].flow[rivers[index].flow.length - 1];
  const next = new Int32Array(rivers.length).fill(-1);
  const before = new Int32Array(rivers.length).fill(-1);
  rivers.forEach((river, index) => {
    const on = river.brook || river.lake === undefined ? undefined : leaving.get(river.lake);
    if (on === undefined || on === index) return;
    const main = before[on];
    if (main >= 0) {
      if (carried(main) >= carried(index)) return;
      next[main] = -1;
    }
    before[on] = index;
    next[index] = on;
  });
  const stems: number[][] = [];
  rivers.forEach((river, index) => {
    if (river.brook || before[index] >= 0) return;
    const stem: number[] = [];
    for (let at = index; at >= 0 && !stem.includes(at); at = next[at]) stem.push(at);
    stems.push(stem);
  });
  return stems;
}
