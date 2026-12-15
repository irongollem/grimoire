import { beforeEach, describe, expect, it, vi } from "vitest";
import { rollTable, sidesOf, type RollableEntry, type RollableTable, type TraceRoll } from "./engine";

/** Throws queued for the next roll; with none queued the real seeded source runs. */
const queued = vi.hoisted(() => [] as number[]);
vi.mock("../rng.ts", async (original) => {
  const real = await original<typeof import("../rng")>();
  return {
    createRng: (seed: number) => {
      const rng = real.createRng(seed);
      if (!queued.length) return rng;
      return () => {
        const next = queued.shift();
        if (next === undefined) throw new Error("threw more dice than were queued");
        return next;
      };
    },
  };
});

beforeEach(() => {
  queued.length = 0;
});

/** The random value that shows `n` on a throw among `of`. */
const face = (n: number, of: number) => (n - 1) / of;

const entry = (label: string, min = 1, max = min, extra: Partial<RollableEntry> = {}): RollableEntry => ({ label, min, max, ...extra });
const table = (id: string, dice: string | null, entries: RollableEntry[]): RollableTable<RollableEntry> => ({
  id,
  name: `Table ${id}`,
  dice,
  entries,
});
const resolver = (...tables: RollableTable<RollableEntry>[]) => (id: string) => tables.find((t) => t.id === id) ?? null;

describe("rolling a die table", () => {
  const road = table("road", "1d6", [entry("wolves", 2, 3), entry("ogre", 5, 6)]);

  it.each([
    [1, null],
    [2, "wolves"],
    [3, "wolves"],
    [4, null],
    [5, "ogre"],
    [6, "ogre"],
  ])("face %i lands on %s, both ends of a range included and gaps empty", (n, label) => {
    queued.push(face(n, 6));
    const result = rollTable(road, { seed: 1 });
    expect(result.rolled).toBe(n);
    expect(result.entry?.label ?? null).toBe(label);
  });
});

describe("rolling a weighted table", () => {
  // Shares 2, 3, 1: faces 1-2, 3-5 and 6.
  const weighted = table("w", null, [
    entry("a", 1, 1, { weight: 2 }),
    entry("b", 1, 1, { weight: 3 }),
    entry("c", 1, 1, { weight: 1 }),
  ]);

  it.each([
    [1, "a"],
    [2, "a"],
    [3, "b"],
    [5, "b"],
    [6, "c"],
  ])("face %i of the total weight is entry %s", (n, label) => {
    queued.push(face(n, 6));
    const result = rollTable(weighted, { seed: 1 });
    expect(result.entry?.label).toBe(label);
    expect(result.rolled).toBe(n);
    expect(result.root.sides).toBe(6);
  });

  it("counts an entry with no usable weight once", () => {
    const loose = table("w", null, [entry("a"), entry("b", 1, 1, { weight: 0 }), entry("c", 1, 1, { weight: 1.5 })]);
    expect(sidesOf(loose)).toBe(3);
  });

  it("rolls nothing on an empty table", () => {
    const result = rollTable(table("w", null, []), { seed: 1 });
    expect(result.rolled).toBeNull();
    expect(result.entry).toBeNull();
  });
});

describe("tables inside entries", () => {
  const inner = table("inner", "1d4", [entry("a ruby", 1, 1), entry("a pearl", 2, 4)]);
  const outer = table("outer", "1d4", [entry("Chest with {{table:inner}} and {{table:inner}}", 1, 4)]);

  it("replaces each token with its own roll, in order", () => {
    queued.push(face(1, 4), face(1, 4), face(3, 4));
    const result = rollTable(outer, { seed: 1, resolve: resolver(inner) });
    expect(result.text).toBe("Chest with a ruby and a pearl");
    expect(result.root.children.map((c) => c.text)).toEqual(["a ruby", "a pearl"]);
  });

  it("gives the same result for the same seed, nested rolls included", () => {
    const gems = table("inner", "1d100", Array.from({ length: 100 }, (_, i) => entry(`gem ${i + 1}`, i + 1)));
    const roll = () => rollTable(outer, { seed: 42, resolve: resolver(gems) });
    expect(roll()).toEqual(roll());
    expect(rollTable(outer, { seed: 43, resolve: resolver(gems) }).text).not.toBe(roll().text);
  });

  it("says when a named table is gone", () => {
    const result = rollTable(outer, { seed: 1 });
    expect(result.text).toBe("Chest with (missing table) and (missing table)");
    expect(result.root.children[0].problem).toBe("missing");
  });

  it("puts (nothing) where a nested roll lands on no entry", () => {
    const sparse = table("inner", "1d4", [entry("a ruby", 1)]);
    queued.push(face(1, 4), face(4, 4), face(1, 4));
    expect(rollTable(outer, { seed: 1, resolve: resolver(sparse) }).text).toBe("Chest with (nothing) and a ruby");
  });

  it("does not roll a table on itself", () => {
    const self = table("self", "1d4", [entry("again: {{table:self}}", 1, 4)]);
    const result = rollTable(self, { seed: 1, resolve: resolver(self) });
    expect(result.root.children).toEqual([expect.objectContaining({ problem: "self", rolled: null })]);
    expect(result.text).toBe("again: Table self");
  });

  it("does not roll a table already above it", () => {
    const a = table("a", "1d4", [entry("{{table:b}}", 1, 4)]);
    const b = table("b", "1d4", [entry("back to {{table:a}}", 1, 4)]);
    const result = rollTable(a, { seed: 1, resolve: resolver(a, b) });
    expect(result.root.children[0].children[0].problem).toBe("self");
    expect(result.text).toBe("back to Table a");
  });

  it("goes five tables deep and no further", () => {
    const chain = Array.from({ length: 8 }, (_, i) => table(`t${i}`, "1d4", [entry(`${i}>{{table:t${i + 1}}}`, 1, 4)]));
    const result = rollTable(chain[0], { seed: 1, resolve: resolver(...chain) });
    const path: TraceRoll<RollableEntry>[] = [result.root];
    while (path[path.length - 1].children.length) path.push(path[path.length - 1].children[0]);
    // The root, five rolled below it, and the sixth refused.
    expect(path.map((n) => n.problem ?? "rolled")).toEqual(["rolled", "rolled", "rolled", "rolled", "rolled", "rolled", "depth"]);
    expect(result.text).toBe("0>1>2>3>4>5>Table t6");
  });
});

describe("roll twice", () => {
  const twice = (extra: Partial<RollableEntry> = {}) => entry("Roll twice", 4, 4, { roll_twice: true, ...extra });

  it("throws twice more among the other faces of a die, the uncovered ones included", () => {
    const road = table("road", "1d4", [entry("wolves", 1), twice()]);
    // Face 4 first; then the top and bottom of the three faces left (1, 2, 3).
    queued.push(face(4, 4), face(3, 3), face(1, 3));
    const result = rollTable(road, { seed: 1 });
    expect(result.text).toBe("(nothing); wolves");
    expect(result.root.children.map((c) => c.rolled)).toEqual([3, 1]);
  });

  it("throws twice more among the other weights", () => {
    const weighted = table("w", null, [
      entry("wolves", 1, 1, { weight: 1 }),
      twice({ weight: 5 }),
      entry("ogre in {{table:where}}", 1, 1, { weight: 1 }),
    ]);
    const where = table("where", "1d4", [entry("a bog", 1, 4)]);
    queued.push(face(2, 7), face(2, 2), face(1, 4), face(1, 2));
    const result = rollTable(weighted, { seed: 1, resolve: resolver(where) });
    expect(result.text).toBe("ogre in a bog; wolves");
  });

  it.each([
    ["1d4" as const, [entry("Roll twice", 1, 4, { roll_twice: true })]],
    [null, [entry("Roll twice", 1, 1, { roll_twice: true })]],
  ])("keeps the label when nothing but roll twice is there to throw for (dice %s)", (dice, entries) => {
    const result = rollTable(table("only", dice, entries), { seed: 1 });
    expect(result.text).toBe("Roll twice");
    expect(result.root.children).toEqual([]);
  });
});
