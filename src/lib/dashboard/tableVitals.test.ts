import { describe, it, expect } from "vitest";
import type { PartyMember } from "@/types/party.types";
import type { ResourcePool } from "@/rules/features/characterFeatures";
import { buildTableVitalsRows as build } from "./tableVitals";

const pool = (key: string, label: string, max: number | "unlimited", recharge: ResourcePool["recharge"] = "long"): ResourcePool =>
  ({ key, label, max, recharge, shortRestRegain: null, pool: false, sources: [label] });
const bardic = pool("bardic_inspiration", "Bardic Inspiration", 3, "short");
const ki = pool("ki", "Ki", 5, "short");

/** The rows with the pools each member holds, by member id. */
const buildTableVitalsRows = (members: PartyMember[], pools: Record<string, ResourcePool[]> = {}) =>
  build(members, new Map(Object.entries(pools)));

/** A minimally valid `PartyMember` — every required column filled with an
 *  inert default so each test only has to override the jsonb fields it's
 *  actually exercising. */
function member(overrides: Partial<PartyMember> = {}): PartyMember {
  return {
    id: "pm-1",
    user_id: "user-1",
    owner_user_id: null,
    is_dm_managed: false,
    campaign_id: "campaign-1",
    ruleset: "2014",
    name: "Aria",
    player_name: null,
    level: 5,
    unspent_levels: 0,
    subrace: null,
    species_id: null,
    disguise_species_id: null,
    disguise_subrace: null,
    background_id: null,
    max_hp: 30,
    current_hp: 30,
    temp_hp: 0,
    speed: 30,
    initiative_bonus: 0,
    current_initiative: null,
    str: 10,
    dex: 10,
    con: 10,
    int: 10,
    wis: 10,
    cha: 10,
    proficiency_bonus: 3,
    origin_grants: { species: null, background: null },
    rule_effects: [],
    skill_proficiencies: {},
    saving_throw_proficiencies: [],
    conditions: [],
    curses: [],
    inspiration: false,
    death_save_successes: 0,
    death_save_failures: 0,
    portrait_url: null,
    notes: null,
    sort_order: 0,
    coins: {},
    tool_proficiencies: [],
    languages: [],
    weapon_masteries: [],
    spell_slots: [],
    spell_slots_used: {},
    temporary_spell_slots: {},
    current_location_id: null,
    days_without_food: 0,
    carry_capacity_override: null,
    resources_used: {},
    class_choices: {},
    active_infusions: [],
    custom_attacks: [],
    level_choices: {},
    concentration: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("buildTableVitalsRows", () => {
  it("drops a member with no slots, no resources and no concentration", () => {
    expect(buildTableVitalsRows([member()])).toEqual([]);
  });

  it("shows a member whose slots are all spent, remaining at zero rather than hidden", () => {
    const rows = buildTableVitalsRows([
      member({ spell_slots: [{ level: 1, max: 2, used: 2, pool: "spellcasting", recovery: "long" }] }),
    ]);
    expect(rows).toEqual([
      {
        id: "pm-1",
        name: "Aria",
        slots: [{ level: 1, pool: "spellcasting", remaining: 0, max: 2 }],
        resources: [],
        concentration: null,
      },
    ]);
  });

  it("shows a member with resources but no spell slots", () => {
    const rows = buildTableVitalsRows(
      [member({ resources_used: { bardic_inspiration: { used: 1, rest: "short" } } })],
      { "pm-1": [bardic] },
    );
    expect(rows).toEqual([
      {
        id: "pm-1",
        name: "Aria",
        slots: [],
        resources: [{ key: "bardic_inspiration", label: "Bardic Inspiration", current: 2, max: 3, rest: "short" }],
        concentration: null,
      },
    ]);
  });

  it("shows a member who is concentrating, with the round it started", () => {
    const rows = buildTableVitalsRows([
      member({
        concentration: { spellId: "bless", spellName: "Bless", castAtLevel: 1, startedRound: 4, appliedEffectIds: [] },
      }),
    ]);
    expect(rows).toEqual([
      {
        id: "pm-1",
        name: "Aria",
        slots: [],
        resources: [],
        concentration: { spellName: "Bless", startedRound: 4 },
      },
    ]);
  });

  it("keeps concentration with no known round rather than inventing one", () => {
    const rows = buildTableVitalsRows([
      member({
        concentration: { spellId: null, spellName: "Bless", castAtLevel: 1, startedRound: null, appliedEffectIds: [] },
      }),
    ]);
    expect(rows[0]!.concentration).toEqual({ spellName: "Bless", startedRound: null });
  });

  it("orders slot groups by level, then pool — default pool before a special one at the same level", () => {
    const rows = buildTableVitalsRows([
      member({
        spell_slots: [
          { level: 1, max: 3, used: 0, pool: "pact", recovery: "short" },
          { level: 2, max: 1, used: 0, pool: "spellcasting", recovery: "long" },
          { level: 1, max: 4, used: 1, pool: "spellcasting", recovery: "long" },
        ],
      }),
    ]);
    expect(rows[0]!.slots.map((s) => `${s.pool}:${s.level}`)).toEqual([
      "spellcasting:1",
      "pact:1",
      "spellcasting:2",
    ]);
  });

  it("drops zero-max slots as legacy noise, not as something to show", () => {
    const rows = buildTableVitalsRows([
      member({ spell_slots: [{ level: 1, max: 0, used: 0, pool: "spellcasting", recovery: "long" }] }),
    ]);
    expect(rows).toEqual([]);
  });

  // Bug caught: the DM's card showed nothing for a pool nobody had spent from, because the maximum came from what the row stored.
  it("shows a pool nothing has been spent from at its full maximum", () => {
    const rows = buildTableVitalsRows([member()], { "pm-1": [ki] });
    expect(rows[0]!.resources).toEqual([{ key: "ki", label: "Ki", current: 5, max: 5, rest: "short" }]);
  });

  // Bug caught: a level taken back left "-1 / 4" on the DM's card, because the spent count outlived the maximum.
  it("reads none left, not a negative count, when more is spent than the maximum", () => {
    const rows = buildTableVitalsRows([member({ resources_used: { ki: { used: 7, rest: "short" } } })], { "pm-1": [{ ...ki, max: 4 }] });
    expect(rows[0]!.resources[0]!.current).toBe(0);
  });

  // Bug caught: unlimited Rage (2014 level 20) had no number to show and printed "NaN" or "0/0".
  it("shows no row for an unlimited pool, nor for one with a maximum of zero", () => {
    const rows = buildTableVitalsRows([member()], { "pm-1": [pool("rage", "Rage", "unlimited", "long"), pool("none", "None", 0)] });
    expect(rows).toEqual([]);
  });

  it("labels a pool by its own label and records the rest it comes back on", () => {
    const rows = buildTableVitalsRows([member()], { "pm-1": [pool("second_wind_charges", "Second Wind", 1, "short"), pool("rage", "Rage", 3)] });
    expect(rows[0]!.resources.map((r) => [r.label, r.rest])).toEqual([["Second Wind", "short"], ["Rage", "long"]]);
  });

  // Bug caught: one member's pools were shown on another's row.
  it("gives each member only the pools held under its own id", () => {
    const rows = buildTableVitalsRows([member({ id: "a", name: "A" }), member({ id: "b", name: "B" })], { b: [ki] });
    expect(rows.map((r) => r.id)).toEqual(["b"]);
  });

  it("never shows negative slots remaining when used exceeds max", () => {
    const rows = buildTableVitalsRows([member({ spell_slots: [{ level: 1, max: 2, used: 5, pool: "spellcasting", recovery: "long" }] })]);
    expect(rows[0]!.slots[0]!.remaining).toBe(0);
  });

  it("treats a concentration with an empty spell name as not concentrating", () => {
    const rows = buildTableVitalsRows([
      member({
        concentration: { spellId: null, spellName: "", castAtLevel: 1, startedRound: 2, appliedEffectIds: [] },
      }),
    ]);
    expect(rows).toEqual([]);
  });

  it("reads a non-numeric startedRound as unknown rather than passing it on", () => {
    const rows = buildTableVitalsRows([
      member({
        concentration: {
          spellId: null,
          spellName: "Bless",
          castAtLevel: 1,
          startedRound: "4" as unknown as number,
          appliedEffectIds: [],
        },
      }),
    ]);
    expect(rows[0]!.concentration).toEqual({ spellName: "Bless", startedRound: null });
  });

  it("treats an empty-object concentration blob as not concentrating", () => {
    const rows = buildTableVitalsRows([
      member({
        concentration: {} as unknown as PartyMember["concentration"],
        spell_slots: [{ level: 1, max: 2, used: 0, pool: "spellcasting", recovery: "long" }],
      }),
    ]);
    expect(rows[0]!.concentration).toBeNull();
  });

  it("only rows members with something to show, preserving party order", () => {
    const nothing = member({ id: "pm-empty", name: "Bystander" });
    const caster = member({ id: "pm-caster", name: "Caster", spell_slots: [{ level: 1, max: 2, used: 1, pool: "spellcasting", recovery: "long" }] });
    const monk = member({ id: "pm-monk", name: "Monk", resources_used: { ki: { used: 2, rest: "short" } } });
    const rows = buildTableVitalsRows([nothing, caster, monk], { "pm-monk": [ki] });
    expect(rows.map((r) => r.id)).toEqual(["pm-caster", "pm-monk"]);
  });
});
