import { describe, expect, it } from "vitest";
import { createRng } from "../../../../src/lib/rng.ts";
import { entriesOf, rollAnswer, tablesAlong, tablesLine, type PlacedTable } from "./roadTables.ts";

const PARENTS: Record<string, string | null> = { coast: null, neverwinter: "coast", leilon: "coast", phandalin: "coast", island: null };
const parentOf = (id: string): string | null => PARENTS[id] ?? null;
const nameOf = (id: string): string => id;
const table = (id: string, placeId: string, over: Partial<PlacedTable> = {}): PlacedTable => ({
  id, name: `Table ${id}`, dice: "1d6", placeId,
  entries: [
    { min: 1, max: 3, label: "Nothing but rain", notes: null, encounterId: null },
    { min: 4, max: 5, label: "Bandits at a toll rope", notes: "They take coin over blood.", encounterId: "enc-1" },
  ],
  ...over,
});

/** A die that seeds the engine so its first throw on `sides` is `face`. */
function landsOn(face: number, sides = 6): () => number {
  let seed = 0;
  while (Math.floor(createRng(seed)() * sides) + 1 !== face) seed++;
  return () => seed;
}

describe("tablesAlong", () => {
  // Bug caught: a region's table read only at the region itself, so no town inside it ever has one.
  it("gives a place the tables of the nearest place it lies inside when it has none of its own", () => {
    const found = tablesAlong(["neverwinter", "leilon"], parentOf, nameOf, [table("road", "coast")]);
    expect(found.map((f) => [f.table.id, f.forPlace])).toEqual([["road", "neverwinter"]]);
  });

  // Bug caught: the region's general table offered at a town that has its own, the opposite of what the DM set up.
  it("lets a place's own tables win over those of what it lies inside", () => {
    const found = tablesAlong(["leilon"], parentOf, nameOf, [table("road", "coast"), table("marsh", "leilon")]);
    expect(found.map((f) => f.table.id)).toEqual(["marsh"]);
  });

  it("finds nothing for places with no table on them or above them", () => {
    expect(tablesAlong(["island"], parentOf, nameOf, [table("road", "coast")])).toEqual([]);
    expect(tablesLine([])).toBeNull();
  });
});

describe("rollAnswer", () => {
  // Bug caught: the entry read off by one at a range's edge (a 3 answered as the 4-to-5 entry).
  it("answers the entry whose range holds the face, at both of its edges", () => {
    expect(rollAnswer(table("t", "coast"), landsOn(3)).content).toContain("Rolled 3 on \"Table t\" (1d6): Nothing but rain");
    expect(rollAnswer(table("t", "coast"), landsOn(4)).content).toContain("Bandits at a toll rope");
  });

  // Bug caught: a prepared fight on the table told as loose words, so the narrator builds another fight for it.
  it("names the prepared fight an entry is, and the DM's note", () => {
    const { content } = rollAnswer(table("t", "coast"), landsOn(5));
    expect(content).toContain("They take coin over blood.");
    expect(content).toContain("encounter_id enc-1");
  });

  // Bug caught: a face no entry covers crashing the turn or being answered with the nearest entry.
  it("says nothing comes of a face no entry covers", () => {
    const { content, isError } = rollAnswer(table("t", "coast"), landsOn(6));
    expect(isError).toBe(false);
    expect(content).toContain("no entry covers it");
  });

  it("refuses a table that is not one of the campaign's placed tables", () => {
    expect(rollAnswer(undefined, landsOn(1)).isError).toBe(true);
  });
});

describe("rollAnswer, weighted and nested (#1449)", () => {
  const entry = (label: string, over: Partial<PlacedTable["entries"][number]> = {}) => ({ min: 0, max: 0, label, notes: null, encounterId: null, ...over });

  // Bug caught: the narrator's roll_table refusing a weighted table as a die it cannot roll, or ignoring the weights.
  it("rolls a weighted table by its weights", () => {
    const weighted = table("w", "coast", { dice: null, entries: [entry("Rain", { weight: 3 }), entry("Snow")] });
    expect(rollAnswer(weighted, landsOn(3, 4)).content).toBe('Rolled 3 on "Table w" (weighted, out of 4): Rain');
    expect(rollAnswer(weighted, landsOn(4, 4)).content).toContain("Snow");
  });

  // Bug caught: a nested entry's note or prepared fight lost, or its token told to the narrator as is.
  it("tells what a named table rolled, with its trace, note and fight", () => {
    const outer = table("t", "coast", { dice: null, entries: [entry("Ambush by {{table:sub}}")] });
    const sub = { id: "sub", name: "Who", dice: null, entries: [entry("gnolls", { notes: "Hungry.", encounterId: "enc-9" })] };
    const { content } = rollAnswer(outer, () => 1, (id) => (id === "sub" ? sub : null));
    expect(content).toContain("(weighted, out of 1): Ambush by gnolls");
    expect(content).toContain('- "Who": rolled 1, gnolls');
    expect(content).toContain("Hungry.");
    expect(content).toContain("encounter_id enc-9");
  });

  it("says when a named table could not be rolled", () => {
    const outer = table("t", "coast", { dice: null, entries: [entry("Ambush by {{table:gone}}")] });
    expect(rollAnswer(outer, () => 1).content).toContain("could not be rolled: there is no such table");
  });

  it("refuses a table with nothing to roll", () => {
    expect(rollAnswer(table("t", "coast", { dice: null, entries: [] }), () => 1).isError).toBe(true);
  });

  // Bug caught: travel printing "null" as the die of a weighted table.
  it("lists a weighted table as weighted", () => {
    expect(tablesLine([{ table: table("w", "coast", { dice: null }), forPlace: "Leilon" }])).toContain('"Table w" (weighted, table_id w)');
  });
});

describe("entriesOf", () => {
  // Bug caught: one malformed row in the stored entries taking the whole table down with it.
  it("keeps the entries that read as entries and leaves the rest", () => {
    expect(entriesOf([{ min: 1, max: 2, label: " Wolves ", encounter_id: "e1" }, { min: 3, label: "no max" }, "junk", null], "1d6")).toEqual([
      { min: 1, max: 2, label: "Wolves", notes: null, encounterId: "e1" },
    ]);
    expect(entriesOf("not a list", "1d6")).toEqual([]);
  });

  // Bug caught: weight and "roll twice" cut off on the way to the engine, or a weighted entry dropped for having no range.
  it("keeps weight and roll_twice, and needs no range on a weighted table", () => {
    expect(entriesOf([{ label: "Rain", weight: 3 }, { label: "Again", roll_twice: true }], null)).toEqual([
      { min: 0, max: 0, label: "Rain", notes: null, encounterId: null, weight: 3 },
      { min: 0, max: 0, label: "Again", notes: null, encounterId: null, roll_twice: true },
    ]);
  });
});
