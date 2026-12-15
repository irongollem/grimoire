import { describe, expect, it } from "vitest";
import type { RollTableEntry } from "@/types/rollTable.types";
import { buildQuestionOptions, entryRefKey, questionEntries, type EntryPicture } from "./options";

const entry = (over: Partial<RollTableEntry> & { id: string }): RollTableEntry => ({
  min: 1,
  max: 1,
  label: "Thing",
  ...over,
});

const pic = (url: string): EntryPicture => ({ name: "n", image_url: url, focal: { x: 10, y: 20 } });

describe("entryRefKey", () => {
  it("keeps a monster and an item with the same id apart", () => {
    expect(entryRefKey({ kind: "monster", id: "x" })).not.toBe(entryRefKey({ kind: "item", id: "x" }));
  });
});

const PLAIN = { gift: false };

describe("buildQuestionOptions", () => {
  it("never hands a player an NPC id, though the NPC's picture is still shown", () => {
    const [opt] = buildQuestionOptions(
      [entry({ id: "e1", ref: { kind: "npc", id: "npc-1" } })],
      new Map([["npc:npc-1", pic("/npc.webp")]]),
      PLAIN,
    );
    expect(opt?.ref).toBeNull();
    expect(opt?.image_url).toBe("/npc.webp");
  });

  it("hands over an NPC's id only in a gift, where the NPC joins the party", () => {
    const [opt] = buildQuestionOptions([entry({ id: "e1", ref: { kind: "npc", id: "npc-1" } })], new Map(), { gift: true });
    expect(opt?.ref).toEqual({ kind: "npc", id: "npc-1" });
  });

  it("keeps a monster ref so a picked creature can be given", () => {
    const [opt] = buildQuestionOptions(
      [entry({ id: "e1", ref: { kind: "monster", id: "srd_wolf" } })],
      new Map([["monster:srd_wolf", pic("/wolf.webp")]]),
      PLAIN,
    );
    expect(opt).toMatchObject({ ref: { kind: "monster", id: "srd_wolf" }, image_url: "/wolf.webp", focal: { x: 10, y: 20 } });
  });

  it("skips an entry with a blank label, which the database would refuse", () => {
    const options = buildQuestionOptions([entry({ id: "a", label: "   " }), entry({ id: "b", label: " Owl " })], new Map(), PLAIN);
    expect(options.map((o) => [o.id, o.label])).toEqual([["b", "Owl"]]);
  });

  it("turns an empty blurb into null and never copies the DM's notes", () => {
    const [opt] = buildQuestionOptions([entry({ id: "a", blurb: "  ", notes: "secret" })], new Map(), PLAIN);
    expect(opt?.blurb).toBeNull();
    expect(JSON.stringify(opt)).not.toContain("secret");
  });

  it("leaves the picture empty when the ref has not resolved", () => {
    const [opt] = buildQuestionOptions([entry({ id: "a", ref: { kind: "item", id: "i1" } })], new Map(), PLAIN);
    expect(opt).toMatchObject({ image_url: null, focal: null, ref: { kind: "item", id: "i1" } });
  });

  it("keeps entry order and each entry's range", () => {
    const options = buildQuestionOptions(
      [entry({ id: "b", min: 4, max: 6 }), entry({ id: "a", min: 1, max: 3 })],
      new Map(),
      PLAIN,
    );
    expect(options.map((o) => [o.id, o.min, o.max])).toEqual([["b", 4, 6], ["a", 1, 3]]);
  });
});

describe("questionEntries (#1449)", () => {
  const T = "11111111-1111-4111-8111-111111111111";
  const sub = (label: string, id = "sub") => ({ id, name: "DM Secret List", dice: null, entries: [{ min: 1, max: 1, label }] });
  const tables = new Map<string, ReturnType<typeof sub>>();
  const resolve = (id: string) => tables.get(id) ?? null;
  const tableOf = (dice: "1d6" | null, entries: RollTableEntry[]) => ({ id: T, name: "Road Secrets", dice, entries });
  const labels = (entries: RollTableEntry[], dice: "1d6" | null = "1d6") =>
    questionEntries(tableOf(dice, entries), { seed: 7, resolve }).entries.map((e) => e.label);

  // Bug caught: a die table that needs nothing new being re-laid, so its ranges or die change on the way out.
  it("leaves a die table without roll-twice or tables as written", () => {
    const entries = [entry({ id: "a", min: 1, max: 2 }), entry({ id: "b", min: 5, max: 6 })];
    expect(questionEntries(tableOf("1d6", entries), { seed: 1, resolve })).toEqual({ dice: "1d6", entries });
  });

  // Bug caught: weighted entries sent with their stored ranges, so the server's die lands on the wrong option.
  it("sends a weighted table as cumulative ranges on its total, without the roll-twice entry", () => {
    const shape = questionEntries(
      tableOf(null, [entry({ id: "a", weight: 3 }), entry({ id: "b", roll_twice: true, weight: 5 }), entry({ id: "c" })]),
      { seed: 1, resolve },
    );
    expect(shape.dice).toBe("1d4");
    expect(shape.entries.map((e) => [e.id, e.min, e.max])).toEqual([["a", 1, 3], ["c", 4, 4]]);
  });

  // Bug caught: a player reading {{table:..}} instead of what it rolled.
  it("puts what a named table rolled in place of its token", () => {
    tables.set("sub", sub("a wolf"));
    expect(labels([entry({ id: "a", label: "You meet {{table:sub}}." })])).toEqual(["You meet a wolf."]);
  });

  // Bug caught: the engine's text for a refused roll ("(missing table)", or the table's own name) reaching players.
  it.each([
    ["a missing table", "gone"],
    ["a table naming itself", T],
  ])("says nothing for %s", (_name, id) => {
    expect(labels([entry({ id: "a", label: `A chest of {{table:${id}}}.` })])).toEqual(["A chest of."]);
  });

  it("says nothing for a named table's self reference or an uncovered face", () => {
    tables.set("sub", sub("coins {{table:sub}}"));
    tables.set("hole", { id: "hole", name: "DM Holes", dice: "1d6", entries: [] } as never);
    expect(labels([entry({ id: "a", label: "Some {{table:sub}} and ({{table:hole}})" })])).toEqual(["Some coins and"]);
  });

  // Bug caught: a "roll twice" inside a named table losing the refusal filter, or printing its own label.
  it("joins what a nested roll-twice threw", () => {
    tables.set("sub", {
      id: "sub",
      name: "Loot",
      dice: null,
      entries: [{ min: 1, max: 1, label: "Roll twice", weight: 1000, roll_twice: true }, { min: 2, max: 2, label: "gold" }],
    } as never);
    expect(labels([entry({ id: "a", label: "Take {{table:sub}}" })])).toEqual(["Take gold; gold"]);
  });

  // Bug caught: a line that came to nothing kept in the shape, leaving a face of a weighted die with no option.
  it("drops a line left without words before the ranges are laid", () => {
    const shape = questionEntries(tableOf(null, [entry({ id: "a", label: "{{table:gone}}", weight: 4 }), entry({ id: "b" })]), { seed: 1, resolve });
    expect([shape.dice, shape.entries.map((e) => [e.id, e.min, e.max])]).toEqual(["1d1", [["b", 1, 1]]]);
  });

  // Bug caught: a die table keeping its faces after a line came to nothing, so a player rolls the hole and reads nothing.
  it("lays a die table again when a line came to nothing, keeping each entry's share", () => {
    const shape = questionEntries(
      tableOf("1d6", [entry({ id: "a", label: "Fog", min: 1, max: 2 }), entry({ id: "b", label: "{{table:gone}}", min: 3, max: 3 }), entry({ id: "c", label: "Rain", min: 4, max: 6 })]),
      { seed: 1, resolve },
    );
    expect([shape.dice, shape.entries.map((e) => [e.id, e.min, e.max])]).toEqual(["1d5", [["a", 1, 2], ["c", 3, 5]]]);
  });

  // Bug caught: the preview re-rolled differently from what is sent.
  it("reads the same for the same seed, and another seed can read otherwise", () => {
    tables.set("sub", { id: "sub", name: "n", dice: null, entries: Array.from({ length: 50 }, (_, i) => ({ min: i, max: i, label: `r${i}` })) } as never);
    const rows = [entry({ id: "a", label: "{{table:sub}}" })];
    const at = (seed: number) => questionEntries(tableOf(null, rows), { seed, resolve }).entries[0].label;
    expect(at(3)).toBe(at(3));
    expect(new Set([1, 2, 3, 4, 5].map(at)).size).toBeGreaterThan(1);
  });
});
