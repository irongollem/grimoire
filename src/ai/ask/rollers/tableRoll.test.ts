import { describe, expect, it } from "vitest";
import { partSeed, rollTablePart, rollTableText, type FindTable } from "./tableRoll";
import type { RollTable } from "@/types/rollTable.types";

const die = (id: string, labels: string[]): RollTable =>
  ({ id, name: id, dice: `1d${labels.length}`, entries: labels.map((label, i) => ({ id: `${id}${i}`, min: i + 1, max: i + 1, label })) }) as unknown as RollTable;

const LABELS = Array.from({ length: 20 }, (_, i) => `entry ${i}`);
const find: FindTable = (id) => (id === "t" ? die("t", LABELS) : id === "nest" ? die("nest", ["{{table:t}} and a bell"]) : null);

describe("rolling a table for a part", () => {
  // Bug caught: a part's value depending on anything but (table, seed): a re-render rerolled it.
  it("is a pure function of the table and the seed", () => {
    const spec = { key: "k", label: "K", tableId: "t" };
    expect(rollTablePart(find, spec, 99)).toEqual(rollTablePart(find, spec, 99));
    const seen = new Set(Array.from({ length: 30 }, (_, seed) => rollTablePart(find, spec, seed)?.value));
    expect(seen.size).toBeGreaterThan(5);
  });

  // Bug caught: a missing table (its book off) read as an empty roll instead of "not here".
  it("is null for a table that is not there", () => {
    expect(rollTableText(find, "absent", 1)).toBeNull();
    expect(rollTablePart(find, { key: "k", label: "K", tableId: "absent" }, 1)).toBeNull();
  });

  // Bug caught: nested tables left as a raw token in the text (the rumours may name tables).
  it("follows a table named inside an entry", () => {
    const text = rollTableText(find, "nest", 3)?.text ?? "";
    expect(text).toMatch(/^entry \d+ and a bell$/);
  });

  it("credits the table by its book line", () => {
    expect(rollTablePart(find, { key: "k", label: "K", tableId: "t" }, 1)?.source).toBe("Grimoire Tables · t");
  });

  // Bug caught: every part of a draft getting the same seed, so the quirk and the voice rolled the same face.
  it("gives each part of a draft its own seed, the same every time", () => {
    expect(partSeed(5, "quirk")).toBe(partSeed(5, "quirk"));
    expect(partSeed(5, "quirk")).not.toBe(partSeed(5, "voice"));
    expect(partSeed(5, "quirk")).not.toBe(partSeed(6, "quirk"));
  });
});
