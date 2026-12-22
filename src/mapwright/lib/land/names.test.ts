import { describe, expect, it } from "vitest";
import {
  desertName,
  fortName,
  freshName,
  landName,
  peakName,
  placeName,
  PORT_ENDINGS,
  rangeName,
  realmName,
  riverName,
  seaName,
  woodName,
} from "@/mapwright/lib/land/names";

describe("names", () => {
  it("answers the same for the same place, whatever was named before it", () => {
    // Bug: a name drawn in sequence, so adding a river upstream renames every river after it.
    const first = riverName(7, 12, -40, new Set());
    const others = new Set(["Zzz", "Yyy"]);
    riverName(7, 99, 3, others);
    peakName(7, 1, 1, others);
    expect(riverName(7, 12, -40, others)).toBe(first);
    expect(riverName(7, 12, -40, new Set())).toBe(first);
    expect(riverName(8, 12, -40, new Set())).not.toBe(first);
    expect(landName(7)).toBe(landName(7));
  });

  it("draws again from the same place when a name is taken, and never gives one twice", () => {
    // Bug: two rivers called the same, or a taken name returned because the set was never filled.
    const taken = new Set<string>();
    const names = Array.from({ length: 30 }, () => riverName(7, 5, 5, taken));
    expect(new Set(names).size).toBe(30);
    expect(taken.size).toBe(30);
    expect(freshName(new Set(["A"]), (draw) => ["A", "B"][draw], "x")).toBe("B");
    // Out of draws, the fallback is numbered until it is free, and taken like any other.
    const used = new Set(["A"]);
    expect(freshName(used, () => "A", "Nameless")).toBe("Nameless");
    expect(freshName(used, () => "A", "Nameless")).toBe("Nameless 2");
    expect(used.size).toBe(3);
  });

  it("gives each kind its own form, so a lettered map reads as one", () => {
    // Bug: the same table behind every kind: a sea named like a peak.
    const taken = new Set<string>();
    expect(peakName(7, 1, 2, taken)).toMatch(/^The \S+/);
    expect(rangeName(7, 3, 4, taken)).toMatch(/(Mountains|Range|downs|Heights)$/);
    expect(woodName(7, 5, 6, taken)).toMatch(/(wood|weald|Forest|holt)$/);
    expect(desertName(7, 7, 8, taken)).toMatch(/(Waste|Sands|Dunes|Barrens)$/);
    expect(seaName(7, 9, 10, taken)).toMatch(/(Sea|Sound|Deeps)$/);
    expect(fortName(7, 11, 12, taken)).toMatch(/^Fort \S+|(Watch|Keep)$/);
    expect(realmName(7, 0, taken)).toMatch(/^(Kingdom of|The March of|Duchy of|The Free) /);
  });

  it("ends a harbour's name in a harbour's ending, some of the time, and an inland name never", () => {
    // Bug: a harbour that cannot be told from a hill town, or an inland town called "-mouth".
    const endings = (harbour: boolean): number => {
      let port = 0;
      for (let i = 0; i < 200; i++) {
        const name = placeName(7, i, 3, harbour, new Set());
        if (PORT_ENDINGS.some((ending) => name.endsWith(ending))) port++;
      }
      return port;
    };
    expect(endings(true)).toBeGreaterThan(60);
    expect(endings(true)).toBeLessThan(180);
    expect(endings(false)).toBe(0);
  });
});
