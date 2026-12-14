import { describe, it, expect } from "vitest";
import { ALL_PLAYER_NAV, defaultPlayerNav, isCaster, isNavItemActive } from "./playerNav";
import type { SpellSlotEntry } from "@/types/party.types";

describe("isNavItemActive", () => {
  it("keeps /play exact", () => {
    expect(isNavItemActive("/play", "/play")).toBe(true);
    expect(isNavItemActive("/play", "/play/character")).toBe(false);
  });
  it("lights the sheet tab on its sub-routes", () => {
    for (const p of ["/play/character", "/play/character/edit", "/play/character/levelup"]) {
      expect(isNavItemActive("/play/character", p)).toBe(true);
    }
  });
  it("matches on a segment boundary", () => {
    expect(isNavItemActive("/play/character", "/play/characterfoo")).toBe(false);
  });
});

describe("ALL_PLAYER_NAV", () => {
  it("has unique ids and paths", () => {
    expect(new Set(ALL_PLAYER_NAV.map((i) => i.id)).size).toBe(ALL_PLAYER_NAV.length);
    expect(new Set(ALL_PLAYER_NAV.map((i) => i.to)).size).toBe(ALL_PLAYER_NAV.length);
  });
});

describe("isCaster", () => {
  const slot = (pool: SpellSlotEntry["pool"], max: number): SpellSlotEntry => ({ level: 1, max, used: 0, pool, recovery: "long" });

  // Bug caught: a Rogue handed a temporary slot, or carrying an empty slot row, getting a Spellbook tab; a warlock (pact only) losing it.
  it.each([
    ["no slots", [], false],
    ["only a temporary slot", [slot("temporary", 1)], false],
    ["a slot row with no slots in it", [slot("spellcasting", 0)], false],
    ["spellcasting slots", [slot("spellcasting", 2)], true],
    ["pact slots only", [slot("pact", 1)], true],
  ])("reads %s", (_name, slots, expected) => {
    expect(isCaster(slots)).toBe(expected);
  });
});

describe("defaultPlayerNav", () => {
  // Order from the design frame (ux-audit/player, y4). Bug caught: Inventory left behind More, or Spellbook on a Rogue's bar.
  it.each([
    [true, ["hearth", "character", "spells", "inventory", "journal"]],
    [false, ["hearth", "character", "inventory", "journal", "spells"]],
  ])("caster %s leads with its tabs and loses none", (caster, lead) => {
    const ids = defaultPlayerNav(caster).map((i) => i.id);
    expect(ids.slice(0, 5)).toEqual(lead);
    expect([...ids].sort()).toEqual(ALL_PLAYER_NAV.map((i) => i.id).sort());
  });
});
