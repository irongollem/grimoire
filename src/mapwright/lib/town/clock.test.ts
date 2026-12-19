import { describe, expect, it } from "vitest";
import { rankClock } from "@/mapwright/lib/town/clock";
import { bornForPopulation, MAX_BORN } from "@/mapwright/lib/town/params";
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
    // 50000 / 6.6 = 7575.7, so 7575 households fit and the 7576th does not.
    const clock = rankClock(houses(7650));
    expect(clock.bornOf.get("h7574")).toBeLessThanOrEqual(MAX_BORN);
    expect(clock.bornOf.get("h7575")).toBe(NEVER);
    expect(clock.dwellingBorn).toHaveLength(7575);
    expect(clock.capacity).toBe(49995);
    expect(clock.toBorn(7600 / 7650)).toBe(NEVER);
  });

  it("runs the born clock on past 20,000 souls, up to MAX_BORN at 50,000", () => {
    // Bug: houses past the 3030th dropped as never built, so a city stops at 20,000, or a date above MAX_BORN.
    const clock = rankClock(houses(7650));
    // The 3031st household (20,001.. souls) is still built, and after the 3030th.
    expect(clock.bornOf.get("h3030")).toBe(bornForPopulation(3031 * 6.6));
    expect(clock.bornOf.get("h3030")).toBeGreaterThan(1);
    expect(clock.bornOf.get("h3029")).toBeLessThanOrEqual(1);
    expect(clock.dwellingBorn[clock.dwellingBorn.length - 1]).toBeLessThanOrEqual(MAX_BORN);
    expect(Math.max(...clock.dwellingBorn)).toBeGreaterThan(1.29);
  });
});
