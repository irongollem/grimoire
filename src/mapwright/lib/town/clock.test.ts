import { describe, expect, it } from "vitest";
import { rankClock } from "@/mapwright/lib/town/clock";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { NEVER } from "@/mapwright/public/town";

/** 37 is coprime with any count used here, so this visits every dwelling once, far from rank order. */
const shuffled = <T>(list: T[]) => list.map((_, i) => list[(i * 37 + 11) % list.length]);

const houses = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `h${i}`, raw: i / count }));

describe("rankClock", () => {
  it("dates the k-th house by rank, whatever order the houses arrive in", () => {
    // Bug: rank taken from input order, or k households counted as k instead of k + 1.
    const list = houses(100);
    const clock = rankClock(shuffled(list));
    // The 91st house makes a town of 91 * 6.6 = 600.6 souls.
    expect(clock.bornOf.get("h90")).toBe(bornForPopulation(600.6));
    expect(clock.dwellingBorn).toEqual(rankClock(list).dwellingBorn);
    expect([...clock.dwellingBorn].sort((a, b) => a - b)).toEqual(clock.dwellingBorn);
    expect(clock.capacity).toBe(660);
  });

  it("breaks a tie in raw time by id", () => {
    // Bug: houses reached at the same moment keep their input order. 40 souls in, so each has its own date.
    const early = Array.from({ length: 5 }, (_, i) => ({ id: `a${i}`, raw: 0 }));
    const clock = rankClock([...early, { id: "c", raw: 0.5 }, { id: "b", raw: 0.5 }]);
    expect(clock.bornOf.get("b")).toBe(bornForPopulation(6 * 6.6));
    expect(clock.bornOf.get("c")).toBe(bornForPopulation(7 * 6.6));
  });

  it("gives raw time the date of the first house that late, so no road follows its houses", () => {
    // Bug: the last house before `raw` is used, or a date past the last house is invented.
    const clock = rankClock(Array.from({ length: 10 }, (_, i) => ({ id: `h${i}`, raw: i })));
    expect(clock.toBorn(7)).toBe(bornForPopulation(8 * 6.6));
    expect(clock.toBorn(6.5)).toBe(bornForPopulation(8 * 6.6));
    expect(clock.toBorn(9.5)).toBe(NEVER);
  });

  it("never builds the house that would pass the largest town", () => {
    // 20000 / 6.6 = 3030.3, so 3030 households fit and the 3031st does not.
    const clock = rankClock(houses(3100));
    expect(clock.bornOf.get("h3029")).toBeLessThanOrEqual(1);
    expect(clock.bornOf.get("h3030")).toBe(NEVER);
    expect(clock.dwellingBorn).toHaveLength(3030);
    expect(clock.toBorn(3090 / 3100)).toBe(NEVER);
  });

  it("merges locked houses at their own dates without ranking them", () => {
    // Bug: a locked house shifts the new ones' ranks, is dropped, or an unbuilt one is counted.
    const list = Array.from({ length: 6 }, (_, i) => ({ id: `h${i}`, raw: i }));
    const clock = rankClock(list, [0.9, NEVER, 0.01]);
    expect(clock.bornOf.get("h5")).toBe(bornForPopulation(6 * 6.6));
    expect(clock.dwellingBorn).toHaveLength(8);
    expect(clock.dwellingBorn).toContain(0.01);
    expect(clock.dwellingBorn.at(-1)).toBe(0.9);
    expect(clock.capacity).toBe(53);
  });

  it("counts locked houses toward the largest town", () => {
    const clock = rankClock(houses(3100), [0.5, 0.5]);
    expect(clock.dwellingBorn).toHaveLength(3030);
  });
});
