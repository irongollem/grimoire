import { describe, expect, it } from "vitest";
import { agree, checkReadings, findingsFor, planWrites, usesKeyOf, writesSql, type CuratedUses } from "./curatedUses.ts";
import type { FeatureText } from "./libraryRows.ts";

const row = (over: Partial<FeatureText> = {}): FeatureText => ({
  id: "r1",
  kind: "species_trait",
  name: "Relentless Endurance",
  source: "srd-2014",
  ruleset: "2014",
  text: "When you are reduced to 0 hit points but not killed outright, you can drop to 1 hit point instead. You can't use this feature again until you finish a long rest.",
  toggle: null,
  activation: null,
  species: null,
  attunement: null,
  ...over,
});
const once: CuratedUses = {
  verdict: "uses",
  uses: { amount: { kind: "fixed", value: 1 }, recharge: "long", pool: false },
  activation: "special",
  evidence: "You can't use this feature again until you finish a long rest.",
};

describe("usesKeyOf", () => {
  it("makes the pool key from the row's name, so the same feature in both editions shares one", () => {
    expect(usesKeyOf("Relentless Endurance")).toBe("relentless_endurance");
    expect(usesKeyOf("Hunter's Prey")).toBe("hunter_s_prey");
  });

  // Bug caught: a name starting with a digit made a key the uses parser refuses, so the row's uses never loaded.
  it("starts a key with a letter whatever the name starts with", () => {
    expect(usesKeyOf("3rd Eye")).toMatch(/^[a-z]/);
  });
});

describe("findingsFor", () => {
  it("passes a reading whose evidence is in the text and whose uses parse", () => {
    expect(findingsFor(once, row())).toEqual([]);
  });

  it("fails a uses entry whose limit is not in the text (a reader remembering another edition)", () => {
    expect(findingsFor({ ...once, evidence: "You can use this feature twice per long rest." }, row())).toContain("evidence: not found word for word in the row's text");
  });

  it("fails a uses entry with no evidence (a limit nobody can find in the text)", () => {
    expect(findingsFor({ ...once, evidence: "" }, row())).toContain("evidence: missing");
  });

  it("fails uses the parser refuses (a recharge the sheet cannot restore)", () => {
    const entry = { ...once, uses: { ...once.uses!, recharge: "combat" } } as unknown as CuratedUses;
    expect(findingsFor(entry, row()).some((f) => f.startsWith("uses.recharge"))).toBe(true);
  });

  it("fails a none entry that carries uses", () => {
    expect(findingsFor({ ...once, verdict: "none" }, row())).toContain("uses: a none entry carries no uses");
  });
});

describe("agree", () => {
  it("agrees on the same uses written with another key order", () => {
    const b: CuratedUses = { ...once, uses: { pool: false, recharge: "long", amount: { value: 1, kind: "fixed" } } };
    expect(agree(once, b, row())).toBe(true);
  });

  it("does not agree when the recharge differs", () => {
    expect(agree(once, { ...once, uses: { ...once.uses!, recharge: "short" } }, row())).toBe(false);
  });

  // The row's own activation is kept, so a reading's guess at it is never written and never compared.
  it("ignores a differing activation when the row already has one, and compares it when it does not", () => {
    const other: CuratedUses = { ...once, activation: "reaction" };
    expect(agree(once, other, row({ activation: "action" }))).toBe(true);
    expect(agree(once, other, row())).toBe(false);
  });
});

describe("planWrites and writesSql", () => {
  const rows = new Map([["r1", row()]]);

  it("writes the key and label from the row, and an activation only where the row has none", () => {
    const report = checkReadings({ r1: once }, { r1: once }, rows);
    expect(planWrites(report, rows, { r1: once })).toEqual([
      { id: "r1", uses: { key: "relentless_endurance", label: "Relentless Endurance", ...once.uses }, activation: "special" },
    ]);
    const withOwn = new Map([["r1", row({ activation: "action" })]]);
    expect(planWrites(checkReadings({ r1: once }, { r1: once }, withOwn), withOwn, { r1: once })[0]!.activation).toBeNull();
  });

  it("touches only library rows that still have no uses, and never replaces an activation already there", () => {
    const sql = writesSql([{ id: "00000000-0000-0000-0000-000000000001", uses: { key: "k", label: "Giant's Might", amount: { kind: "proficiency" }, recharge: "long", pool: false }, activation: "bonus_action" }]);
    expect(sql).toContain("and f.user_id is null");
    expect(sql).toContain("and not f.mechanics ? 'uses'");
    expect(sql).toContain("or f.mechanics ? 'activation' then '{}'::jsonb");
    expect(sql).toContain("Giant''s Might");
  });
});
