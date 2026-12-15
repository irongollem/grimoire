import { describe, expect, it } from "vitest";
import type { PassiveEffect } from "../../systems/dnd5e/engine/effects.types.ts";
import type { EngineFeature } from "../../systems/dnd5e/engine/subject.types.ts";
import type { RunCombatant } from "../../types/encounter.types.ts";
import { combatantSpeeds, type SpeedSources } from "./combatantSpeeds.ts";
import { movementBudgetFeet } from "./terrain/movementBudget.ts";

function c(over: Partial<RunCombatant>): RunCombatant {
  return {
    instance_id: "x", type: "monster", name: "x", faction_id: "f", initiative: 1, hp: 1, max_hp: 1, ac: "10",
    conditions: [], curses: [], death_saves: { successes: 0, failures: 0 }, dex_mod: 0, ...over,
  };
}
const sources = {
  monsters: [
    { id: "wolf", stat_block: { speed: "40 ft." } },
    { id: "ogre", stat_block: { speed: "40 ft., climb 20 ft." } },
    { id: "blank", stat_block: null },
  ],
  npcs: [{ id: "n1", stat_block: { speed: "25 ft." } }],
  members: [
    { id: "pm1", speed: 30 },
    { id: "pm2", speed: 30, origin_grants: { species: { speed: { walk: 30, fly: 50 }, subrace: null } } },
  ],
  companions: [{ id: "hawk", stat_block: { speed: "10 ft., fly 60 ft." } }],
} as unknown as SpeedSources;
const NONE = { extras: {}, ruleset: "2024" } as const;
const feature = (name: string, ...passive: PassiveEffect[]): EngineFeature => ({ feature: { id: name, name }, mechanics: { passive } });
const fastMovement = feature("Fast Movement", { kind: "speed", mode: "walk", op: "add", value: [{ kind: "flat", value: 10 }] });
const WOLF_FORM = { monster_id: "wolf", beast_name: "Wolf", beast_image_url: null, beast_hp: 11, beast_max_hp: 11, beast_ac: "13", beast_dex: 10 };
const walk = (...args: Parameters<typeof combatantSpeeds>) => combatantSpeeds(...args)?.speeds.walk;

describe("a combatant's speeds", () => {
  it("a monster walks at its stat block's walking speed and keeps its climb", () => {
    expect(combatantSpeeds(c({ monster_id: "ogre" }), sources, NONE)?.speeds).toEqual({ walk: 40, climb: 20 });
  });
  it("a character walks at the sheet's speed, with its species' other movements", () => {
    expect(walk(c({ type: "player", party_member_id: "pm1" }), sources, NONE)).toBe(30);
    expect(combatantSpeeds(c({ type: "player", party_member_id: "pm2" }), sources, NONE)?.speeds).toEqual({ walk: 30, fly: 50 });
  });
  // Bug: a companion had no base on the board, so no condition ever reached its speed and its move counter said unknown.
  it("a companion moves at its stat block's speeds, its conditions on them", () => {
    const hawk = c({ type: "player", companion_id: "hawk" });
    expect(combatantSpeeds(hawk, sources, NONE)?.speeds).toEqual({ walk: 10, fly: 60 });
    expect(walk({ ...hawk, conditions: [{ name: "Grappled" }] }, sources, NONE)).toBe(0);
  });
  it("an NPC walks at its stat block's speed", () => {
    expect(walk(c({ npc_id: "n1" }), sources, NONE)).toBe(25);
  });
  // Bug: the caller's features never reached the speed, so a Barbarian's Fast Movement was left off the move counter.
  it("adds what the extras hold to the sheet's speed", () => {
    expect(walk(c({ type: "player", party_member_id: "pm1" }), sources, { extras: { features: [fastMovement] }, ruleset: "2024" })).toBe(40);
  });
  // Bug: a Grappled combatant kept its walking speed on the move counter.
  it("puts the combatant's own conditions on its speed", () => {
    expect(walk(c({ monster_id: "wolf", conditions: [{ name: "Grappled" }] }), sources, NONE)).toBe(0);
  });
  // Bug: the form's speed was added to the druid's own features' bonus from the character's walk, or the druid's own walk was used.
  it("a wild-shaped druid starts from the beast's speed, never its own or its species'", () => {
    const druid = c({ type: "player", party_member_id: "pm2", wildshape: WOLF_FORM });
    expect(combatantSpeeds(druid, sources, NONE)?.speeds).toEqual({ walk: 40 });
  });
  // Bug: while shaped, the druid's gear and features were counted as if the beast wore them: the caller leaves them out, and the base is the beast's alone.
  it("a form's block that is not loaded says nothing, not the character's own walk", () => {
    const druid = c({ type: "player", party_member_id: "pm1", wildshape: { ...WOLF_FORM, monster_id: "gone" } });
    expect(combatantSpeeds(druid, sources, NONE)).toBeNull();
  });
  it("says nothing when nothing on the board names a speed", () => {
    expect(combatantSpeeds(c({ monster_id: "blank" }), sources, NONE)).toBeNull();
    expect(combatantSpeeds(c({}), sources, NONE)).toBeNull();
    expect(combatantSpeeds(c({ type: "player", party_member_id: "unknown" }), sources, NONE)).toBeNull();
  });
  // Bug: the budget applied the conditions a second time to a speed that already had them, so Exhaustion 2 halved 30 to 15 and again to 7.
  it("the budget takes the composed speed whole: conditions count once", () => {
    const tired = c({ monster_id: "wolf", conditions: [{ name: "Exhaustion", level: 2 }] });
    const speeds = combatantSpeeds(tired, sources, { extras: {}, ruleset: "2014" });
    expect(movementBudgetFeet({ speed: speeds === null ? null : speeds.speeds.walk, movementUsed: 5 })).toBe(15);
  });
});
