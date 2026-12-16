import { describe, it, expect } from "vitest";
import { ALL_PLAYER_NAV, defaultPlayerNav, groupPlayerNav, isCaster, isNavItemActive, unreadBehindMore } from "./playerNav";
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

describe("groupPlayerNav", () => {
  const pick = (...ids: string[]) => ids.flatMap((id) => ALL_PLAYER_NAV.filter((item) => item.id === id));

  // Bug caught: the sidebar listing each group in config order, so a player's saved order applies to the bar only.
  it("keeps the saved order inside each group, in the design's group order", () => {
    const groups = groupPlayerNav(pick("rules", "journal", "atlas", "hearth", "bestiary", "calendar"));
    expect(groups.map((g) => [g.id, g.items.map((i) => i.id)])).toEqual([
      ["play", ["journal", "hearth"]],
      ["world", ["atlas", "calendar"]],
      ["rules", ["rules", "bestiary"]],
    ]);
  });

  // Bug caught: a "Between sessions" heading with nothing under it in a campaign with the Workshop and Interlude off.
  it("leaves out a group with nothing in it", () => {
    expect(groupPlayerNav(pick("home")).map((g) => g.id)).toEqual(["foot"]);
  });

  // Design frame y5 (Desktop): which tab sits under which heading. Bug caught: a tab filed under the wrong one.
  it("files the tabs as the design lists them", () => {
    const byGroup = Object.fromEntries(groupPlayerNav(defaultPlayerNav(true)).map((g) => [g.id, g.items.map((i) => i.id).sort()]));
    expect(byGroup).toEqual({
      play: ["character", "hearth", "inventory", "journal", "spells"],
      world: ["atlas", "calendar", "factions", "party", "web"],
      rules: ["bestiary", "rules"],
      between: ["crafting", "downtime"],
      foot: ["fallen", "home"],
    });
  });
});

describe("unreadBehindMore", () => {
  const pinned = ALL_PLAYER_NAV.filter((item) => item.id === "hearth" || item.id === "journal");
  const behind = ALL_PLAYER_NAV.filter((item) => item.id === "journal");

  // Bug caught: More dotted for a tab already on the nav, silent for one behind it, or deaf to a moved Hearth's cards.
  it.each([
    ["an unread pinned tab", ["/play/journal"], 0, pinned, false],
    ["an unread tab behind More", ["/play/atlas"], 0, pinned, true],
    ["cards on a pinned Hearth", [], 2, pinned, false],
    ["cards on a Hearth behind More", [], 2, behind, true],
    ["a Hearth behind More with nothing waiting", [], 0, behind, false],
  ])("reads %s", (_name, unread, waiting, tabs, expected) => {
    expect(unreadBehindMore(unread, waiting, tabs)).toBe(expected);
  });
});
