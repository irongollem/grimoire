import { describe, expect, it } from "vitest";
import {
  innateSorceryBoosts,
  isInnateSorceryActive,
  metamagicLimit,
  sorcerousRestorationAmount,
  sorceryPointMaximum,
  sorceryUses,
} from "@/rules/sorcererFeatures";

describe("2024 Sorcerer features", () => {
  // 2024 PHB "Sorcerer" table: Sorcery Points equal Sorcerer level, from level 2.
  it("starts Sorcery Points at level 2 and caps them at level 20", () => {
    expect(sorceryPointMaximum(1)).toBe(0);
    expect(sorceryPointMaximum(2)).toBe(2);
    expect(sorceryPointMaximum(20)).toBe(20);
    expect(sorceryPointMaximum(25)).toBe(20);
  });

  // 2024 PHB "Sorcerous Restoration": regain expended points equal to half Sorcerer level (rounded down), level 5.
  it("restores half the Sorcerer level without exceeding the maximum", () => {
    expect(sorcerousRestorationAmount(4, 0, 4)).toBe(0);
    expect(sorcerousRestorationAmount(5, 0, 5)).toBe(2);
    expect(sorcerousRestorationAmount(9, 7, 9)).toBe(2);
  });

  // 2024 PHB "Innate Sorcery": lasts 1 minute.
  it("expires Innate Sorcery after one minute", () => {
    expect(isInnateSorceryActive({ class_choices: {
      innate_sorcery_active: true,
      innate_sorcery_expires_at: "2026-07-20T12:01:00Z",
    } }, Date.parse("2026-07-20T12:00:30Z"))).toBe(true);
    expect(isInnateSorceryActive({ class_choices: {
      innate_sorcery_active: true,
      innate_sorcery_expires_at: "2026-07-20T12:01:00Z",
    } }, Date.parse("2026-07-20T12:01:00Z"))).toBe(false);
  });

  // 2024 PHB "Sorcery Incarnate": the level 7 feature that temporarily allows two Metamagic options at once.
  it("allows two options only during revised Sorcery Incarnate", () => {
    expect(metamagicLimit("2014", 20, true)).toBe(1);
    expect(metamagicLimit("2024", 6, true)).toBe(1);
    expect(metamagicLimit("2024", 7, false)).toBe(1);
    expect(metamagicLimit("2024", 7, true)).toBe(2);
  });
});

describe("sorceryUses", () => {
  const spent = (innate: number, points: number) => ({
    resources_used: {
      ...(innate > 0 ? { innate_sorcery: { used: innate, rest: "long" as const } } : {}),
      ...(points > 0 ? { sorcery_points: { used: points, rest: "long" as const } } : {}),
    },
  });

  // Bug caught: the sheet read "0/2" for a Sorcerer who had spent nothing, because the pool was only there once stored.
  it("a Sorcerer who has spent nothing has every use and every point", () => {
    expect(sorceryUses(spent(0, 0), 5)).toEqual({ innate: { current: 2, max: 2 }, points: { current: 5, max: 5 } });
  });

  it("subtracts what is spent", () => {
    expect(sorceryUses(spent(1, 3), 5)).toEqual({ innate: { current: 1, max: 2 }, points: { current: 2, max: 5 } });
  });

  // Bug caught: points spent at level 6 read negative after a level was taken back to 4.
  it("shows none, not a negative count, when the level fell below what was spent", () => {
    expect(sorceryUses(spent(0, 6), 4).points).toEqual({ current: 0, max: 4 });
  });
});

describe("innateSorceryBoosts", () => {
  // Bug caught: Innate Sorcery boosted a spell by the class's NAME ("Sorcerer"), so a multiclass character's other class's
  // spells were boosted too (or a custom class that grants the pool was not).
  it("boosts the spells of the class row that grants the pool, not another class's", () => {
    expect(innateSorceryBoosts("row-sorc", "row-sorc")).toBe(true);
    expect(innateSorceryBoosts("row-wizard", "row-sorc")).toBe(false);
  });

  it("boosts nothing for a character no class of which holds the pool", () => {
    expect(innateSorceryBoosts("row-wizard", null)).toBe(false);
    expect(innateSorceryBoosts(null, null)).toBe(false);
  });

  it("boosts a spell with no per-class casting to say otherwise, when something holds the pool", () => {
    expect(innateSorceryBoosts(null, "row-sorc")).toBe(true);
  });
});
