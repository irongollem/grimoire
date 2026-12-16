import { describe, expect, it } from "vitest";
import { crText, crToNumber } from "@/lib/monsterDisplay";
import { crToXp } from "@/types/encounter.types";
import { estimateCr } from "./crMethod";
import { CR_TABLE } from "./crTable";
import { averageHitPoints, crStartFields } from "./startFields";

/**
 * Expected values are worked by hand from the published 5e monster-creation table (DMG 2014 "Creating a Monster",
 * "Monster Statistics by Challenge Rating") with this module's conventions (one step is one table row, trunc toward
 * zero, average to the nearest row, ties up: app convention). Only the Goblin and the Wolf are compared with their
 * official rating, because the method agrees with the book there; the rest pin the METHOD, and some miss on purpose.
 */
const crs = (e: ReturnType<typeof estimateCr>) => [e.defensive.cr, e.offensive.cr, e.final.cr];

describe("estimateCr worked examples", () => {
  // Goblin (official CR 1/4): HP 7 is the 1/8 row, AC 15 is 2 over 13 so one row up = 1/4; 5 damage is the 1/4 row, +4 is 1 over 3, under a step.
  it("Goblin lands on its official 1/4", () => {
    expect(crs(estimateCr({ hp: 7, ac: 15, damagePerRound: 5, attackBonus: 4 }))).toEqual(["1/4", "1/4", "1/4"]);
  });

  // Wolf (official CR 1/4): defence 1/8, offence 1/2 (7 damage), average 0.3125 is nearer 1/4 (0.25) than 1/2.
  it("Wolf lands on its official 1/4", () => {
    expect(crs(estimateCr({ hp: 11, ac: 13, damagePerRound: 7, attackBonus: 4 }))).toEqual(["1/8", "1/2", "1/4"]);
  });

  // Method pin, official CR 2: HP 59 is 1/2, AC 11 is 2 under 13 so a row down = 1/4; 13 damage is CR 1, +6 is 3 over 3 so one step = 2; average 1.125 = 1.
  it("Ogre pins the method (official 2, the method says 1)", () => {
    expect(crs(estimateCr({ hp: 59, ac: 11, damagePerRound: 13, attackBonus: 6 }))).toEqual(["1/4", "2", "1"]);
  });

  // Method pin, official CR 3: HP 59 is 1/2, AC 13 matches; 24 damage is CR 3, +7 is 3 over 4 so one step = 4; average 2.25 = 2.
  it("Owlbear pins the method (official 3, the method says 2)", () => {
    expect(crs(estimateCr({ hp: 59, ac: 13, damagePerRound: 24, attackBonus: 7 }))).toEqual(["1/2", "4", "2"]);
  });

  // Method pin, official CR 5: HP 84 is CR 1, AC 15 +1 step = 2; 29 damage is CR 4, +7 is 2 over 5 so +1 = 5; average 3.5 ties up to 4.
  it("Troll pins the method and the tie rule", () => {
    const e = estimateCr({ hp: 84, ac: 15, damagePerRound: 29, attackBonus: 7 });
    expect(crs(e)).toEqual(["2", "5", "4"]);
    expect(e.final.tie).toBe(true);
  });

  // Method pin, official CR 17: HP 256 is CR 13, AC 19 is only 1 over 18 (no step); 54 damage is CR 8, +14 is 7 over 7 so 3 steps = 11; average 12.
  it("Adult Red Dragon pins the method (official 17)", () => {
    expect(crs(estimateCr({ hp: 256, ac: 19, damagePerRound: 54, attackBonus: 14 }))).toEqual(["13", "11", "12"]);
  });
});

describe("estimateCr rules", () => {
  // Bug: averaging rounded down (or half to even), turning 1/4 with 1/2 into 1/4.
  it("an exact tie between two rows goes up", () => {
    // HP 40 is 1/4, AC 13: def 1/4. 7 damage is 1/2, +3: off 1/2. Average 0.375, exactly halfway.
    const e = estimateCr({ hp: 40, ac: 13, damagePerRound: 7, attackBonus: 3 });
    expect(e.final.cr).toBe("1/2");
    expect(e.final.average).toBe(0.375);
    expect(e.final.tie).toBe(true);
  });

  // Bug: reporting a tie when the average merely rounds.
  it("a plain rounding is not a tie", () => {
    expect(estimateCr({ hp: 11, ac: 13, damagePerRound: 7, attackBonus: 4 }).final.tie).toBe(false);
  });

  // Bug: Math.floor on the AC difference, so 1 under (-1) became one step down.
  it.each([
    { ac: 12, steps: 0 },
    { ac: 11, steps: -1 },
    { ac: 10, steps: -1 },
    { ac: 9, steps: -2 },
    { ac: 14, steps: 0 },
    { ac: 15, steps: 1 },
  ])("AC $ac against a 13 row is $steps steps (truncated toward zero)", ({ ac, steps }) => {
    expect(estimateCr({ hp: 100, ac, damagePerRound: 15, attackBonus: 3 }).defensive.steps).toBe(steps);
  });

  // Bug: stepping in whole CR values, so 1/8 plus a step skipped to 1.
  it("a step is one table row, across the fractional ratings", () => {
    const e = estimateCr({ hp: 7, ac: 15, damagePerRound: 2, attackBonus: 3 });
    expect(e.defensive.cr).toBe("1/4");
    expect(estimateCr({ hp: 36, ac: 15, damagePerRound: 2, attackBonus: 3 }).defensive.cr).toBe("1/2");
    expect(estimateCr({ hp: 50, ac: 15, damagePerRound: 2, attackBonus: 3 }).defensive.cr).toBe("1");
  });

  // Bug: stepping down from CR 0 wrapped or went negative.
  it("never goes below CR 0", () => {
    const e = estimateCr({ hp: 1, ac: 1, damagePerRound: 0, attackBonus: -5 });
    expect(crs(e)).toEqual(["0", "0", "0"]);
    expect(e.offTable).toBe(false);
  });

  // Bug: AC compared with the final row, or iterated, instead of once against the hit point row.
  it("compares AC with the hit point row's AC, once", () => {
    const e = estimateCr({ hp: 300, ac: 21, damagePerRound: 1, attackBonus: 3 });
    expect(e.defensive).toMatchObject({ hpBand: { cr: "16" }, tableAc: 18, acDiff: 3, steps: 1, cr: "17" });
  });

  // Bug: a save DC read against the attack column (or the other way round).
  it("a save DC is compared with the table's DC, not its attack bonus", () => {
    // 29 damage is CR 4: attack +5, DC 14. DC 16 is 2 over = +1 step = CR 5.
    const e = estimateCr({ hp: 100, ac: 13, damagePerRound: 29, saveDc: 16 });
    expect(e.offensive).toMatchObject({ kind: "save", tableValue: 14, diff: 2, steps: 1, cr: "5" });
  });

  // Bug: attack bonus ignored when both are given.
  it("an attack bonus wins over a save DC", () => {
    expect(estimateCr({ hp: 100, ac: 13, damagePerRound: 29, attackBonus: 5, saveDc: 30 }).offensive.kind).toBe("attack");
  });

  // Bug: damage 4.9 counted as 5 (bands are whole numbers).
  it("fractional damage drops to the whole number below it", () => {
    expect(estimateCr({ hp: 100, ac: 13, damagePerRound: 5.9, attackBonus: 3 }).offensive.damageBand.cr).toBe("1/4");
    expect(estimateCr({ hp: 100, ac: 13, damagePerRound: 3.9, attackBonus: 3 }).offensive.damageBand.cr).toBe("1/8");
  });

  // Bug: crash or a missing row for numbers past the table; flag must be set.
  it("holds at CR 30 and flags numbers beyond the table", () => {
    const hp = estimateCr({ hp: 900, ac: 19, damagePerRound: 100, attackBonus: 10 });
    expect(hp.defensive.cr).toBe("30");
    expect(hp.offTable).toBe(true);
    const dmg = estimateCr({ hp: 100, ac: 13, damagePerRound: 400, attackBonus: 14 });
    expect(dmg.offensive.cr).toBe("30");
    expect(dmg.offTable).toBe(true);
  });

  // Bug: hit points or damage below the table's first row falling through to the LAST row (CR 30).
  it("reads hit points or damage below the table as the first row", () => {
    const e = estimateCr({ hp: 0, ac: 13, damagePerRound: -3, attackBonus: 3 });
    expect(e.defensive.hpBand.cr).toBe("0");
    expect(e.offensive.damageBand.cr).toBe("0");
    expect(e.offTable).toBe(false);
  });

  // Bug: a step past CR 30 indexing off the end of the table.
  it("clamps a step past CR 30 and flags it", () => {
    const e = estimateCr({ hp: 850, ac: 25, damagePerRound: 320, attackBonus: 14 });
    expect(e.defensive.cr).toBe("30");
    expect(e.offTable).toBe(true);
    expect(estimateCr({ hp: 850, ac: 19, damagePerRound: 320, attackBonus: 14 }).offTable).toBe(false);
  });

  // Bug: NaN from an unreadable field flowing through to a rating.
  it("refuses numbers that are not finite", () => {
    expect(() => estimateCr({ hp: Number.NaN, ac: 13, damagePerRound: 5, attackBonus: 3 })).toThrow(RangeError);
    expect(() => estimateCr({ hp: 10, ac: 13, damagePerRound: 5, attackBonus: Number.POSITIVE_INFINITY })).toThrow(RangeError);
  });

  // Bug: CR 0 given 10 XP for a creature that cannot hurt anyone.
  it("CR 0 is 0 XP with no damage and 10 XP with some", () => {
    expect(estimateCr({ hp: 2, ac: 10, damagePerRound: 0, attackBonus: 3 }).final.xp).toBe(0);
    expect(estimateCr({ hp: 2, ac: 10, damagePerRound: 1, attackBonus: 3 }).final.xp).toBe(10);
  });

  // The XP and proficiency come from the final row (CR 1: 200 XP, +2; CR 5: 1,800 XP, +3).
  it("reports the final rating's XP and proficiency bonus", () => {
    expect(estimateCr({ hp: 59, ac: 11, damagePerRound: 13, attackBonus: 6 }).final).toMatchObject({ xp: 200, proficiencyBonus: 2 });
    expect(estimateCr({ hp: 140, ac: 15, damagePerRound: 35, attackBonus: 6 }).final).toMatchObject({ cr: "5", xp: 1800, proficiencyBonus: 3 });
  });
});

describe("the table", () => {
  // Bug: a typo leaving a hole or an overlap, so a number falls in no row or two rows.
  it("hit point and damage ranges are contiguous from 1 to 850 and 0 to 320", () => {
    expect(CR_TABLE).toHaveLength(34);
    expect(CR_TABLE[0].hpMin).toBe(1);
    expect(CR_TABLE[0].damageMin).toBe(0);
    CR_TABLE.slice(1).forEach((r, i) => {
      expect(r.hpMin).toBe(CR_TABLE[i].hpMax + 1);
      expect(r.damageMin).toBe(CR_TABLE[i].damageMax + 1);
      expect(r.value).toBeGreaterThan(CR_TABLE[i].value);
    });
    expect(CR_TABLE[33]).toMatchObject({ hpMax: 850, damageMax: 320 });
  });
});

describe("starting fields from a stat block", () => {
  // Bug: "36 (8d8)" read as 8, or a dice expression read as its first number.
  it.each([
    ["36 (8d8)", 36],
    ["8d8+16", 52],
    ["59", 59],
    ["", null],
    ["lots", null],
  ])("hit points %j average %j", (text, avg) => {
    expect(averageHitPoints(text)).toBe(avg);
  });

  it("leaves damage and attack out, and a missing AC null", () => {
    expect(crStartFields({ armor_class: 15, hit_points: "2d8+2" })).toEqual({ hp: 11, ac: 15 });
    expect(crStartFields({ armor_class: Number.NaN, hit_points: "" })).toEqual({ hp: null, ac: null });
  });
});

describe("one copy of a rating's XP and its stored form", () => {
  // Bug: a second XP table in crTable.ts with a typo, so the card quotes a different XP than the encounter builder.
  it.each(CR_TABLE.map((r, i) => [r.cr, i] as const))("CR %s: the XP the estimate reports is crToXp", (cr) => {
    // HP and damage chosen so the average lands on this row: both bands are this row's own.
    const r = CR_TABLE.find((x) => x.cr === cr)!;
    const e = estimateCr({ hp: r.hpMin, ac: r.armorClass, damagePerRound: Math.max(r.damageMin, 1), attackBonus: r.attackBonus });
    expect(e.final.cr).toBe(cr);
    expect(e.final.xp).toBe(crToXp(cr));
  });

  // Bug: a creature with no attacks worth 10 XP at CR 0.
  it("CR 0 with no damage is worth nothing, with damage 10", () => {
    expect(estimateCr({ hp: 3, ac: 10, damagePerRound: 0 }).final.xp).toBe(0);
    expect(estimateCr({ hp: 3, ac: 10, damagePerRound: 1 }).final.xp).toBe(10);
  });

  // Bug: Apply writing "0.25" where the editor's own field ("1/4" placeholder and default) and the book write "1/4", so one
  // creature reads two ways. The editor's CR field is a plain text box; the form it writes is the book's (crText), and it
  // reads back to the table's value.
  it.each(CR_TABLE.map((r) => [r.cr, r.value] as const))("CR %s is written in the editor's form and reads back", (cr, value) => {
    expect(crText(cr)).toBe(cr);
    expect(crToNumber(cr)).toBe(value);
  });
});

describe("hit points between two whole numbers", () => {
  // Bug: 6.5 sat in the gap between the CR 0 row (to 6) and the 1/8 row (from 7), so the band lookup failed and gave CR 30 off-table.
  it("floor to the row below, as damage does", () => {
    const a = estimateCr({ hp: 6.5, ac: 13, damagePerRound: 1, attackBonus: 3 });
    expect(a.defensive.hpBand.cr).toBe("0");
    expect(a.offTable).toBe(false);
    expect(estimateCr({ hp: 7.9, ac: 13, damagePerRound: 1, attackBonus: 3 }).defensive.hpBand.cr).toBe("1/8");
    expect(estimateCr({ hp: 850.5, ac: 19, damagePerRound: 1, attackBonus: 3 }).offTable).toBe(false);
  });
});
