import { describe, expect, it } from "vitest";
import { armorFromImportedText } from "./armorFromText";

const plusOne = { passive: [{ kind: "ac_bonus", add: [{ kind: "flat", value: 1 }] }] };

describe("armorFromImportedText (import time only)", () => {
  // Bug caught: Dex handling per printed form, which decides the whole AC of an imported armour.
  it.each([
    ["18", { kind: "body", category: "heavy", base: 18, dex: "none" }],
    ["11 + Dex modifier", { kind: "body", category: "light", base: 11, dex: "full" }],
    ["11 + Dex", { kind: "body", category: "light", base: 11, dex: "full" }],
    ["14 + Dex modifier (max 2)", { kind: "body", category: "medium", base: 14, dex: 2 }],
    ["AC 14 + Dex (max 2)", { kind: "body", category: "medium", base: 14, dex: 2 }],
  ])("reads body armour %s", (text, armor) => {
    expect(armorFromImportedText(text, "armor")).toEqual({ armor, mechanics: {} });
  });

  // Bug caught: a "+1 (12 + Dex modifier)" read as base 1, or the magic bonus lost.
  it("splits a magic bonus from the armour it wraps", () => {
    expect(armorFromImportedText("+1 (12 + Dex modifier)", "armor")).toEqual({
      armor: { kind: "body", category: "light", base: 12, dex: "full" },
      mechanics: plusOne,
    });
  });

  // Bug caught: a shield counted by its leading number (0, or the 11 + Dex printed before it) instead of the trailing bonus.
  it.each([
    ["2", 2],
    ["0 +2", 2],
    ["11 + Dex modifier +2", 2],
    ["+2", 2],
  ])("reads shield %s as a bonus of %i", (text, bonus) => {
    expect(armorFromImportedText(text, "shield")).toEqual({ armor: { kind: "shield", bonus }, mechanics: {} });
  });

  // Bug caught: a "+1" shield losing either its own bonus or the magic one.
  it("reads a magic shield's bonus and its enchantment", () => {
    expect(armorFromImportedText("+1 (2)", "shield")).toEqual({ armor: { kind: "shield", bonus: 2 }, mechanics: plusOne });
  });

  // Bug caught: a ring's printed "+1" AC (Ring of Protection) lost, or turned into armour.
  it("reads a bare bonus on a non-armour item as an effect only", () => {
    expect(armorFromImportedText("+1", "ring")).toEqual({ armor: null, mechanics: plusOne });
    expect(armorFromImportedText("+1", "armor")).toEqual({ armor: null, mechanics: plusOne });
  });

  // Bug caught: a guess written as armour when the text is not one of the forms.
  it("gives no armour for text it cannot read", () => {
    expect(armorFromImportedText("see description", "armor")).toEqual({ armor: null, mechanics: {} });
    expect(armorFromImportedText("11 + Dex modifier", "shield")).toEqual({ armor: null, mechanics: {} });
    expect(armorFromImportedText("12", "ring")).toEqual({ armor: null, mechanics: {} });
    expect(armorFromImportedText("99", "armor")).toEqual({ armor: null, mechanics: {} });
    expect(armorFromImportedText(null, "armor")).toEqual({ armor: null, mechanics: {} });
  });
});
