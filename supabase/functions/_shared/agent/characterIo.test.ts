import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseFake, type SupabaseFake } from "@/test/supabaseFake";
import { NO_CASTING, type PlayerSheets } from "../../../../src/rules/fight/playerSheet";
import { grantedOf } from "../../../../src/test/playerSheets";
import { loadPartyMember } from "./characterIo";

// The sheet loader is the rolls' and the fight's own (`loadPlayerSheets`); here it hands back what the test states of the character.
const h = vi.hoisted(() => ({ features: [] as unknown[], levels: 5 }));
vi.mock("../fightPlayerSheets.ts", () => ({
  loadPlayerSheets: async (): Promise<PlayerSheets> => ({
    members: [{ id: "m1", ruleset: "2014", class_choices: {}, rule_effects: [], str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, proficiency_bonus: 3, saving_throw_proficiencies: [], wildshape_state: null, speed: 30, levels_spent: h.levels, custom_attacks: [], spell_slots: [], resources_used: {} }],
    inventory: [], items: [], beasts: [], casting: NO_CASTING, granted: { m1: grantedOf(...(h.features as never[])) },
  }),
}));

// Whether the Narrator is told the played character may level up (#1298) is read from the levels it holds to spend,
// worded by the campaign's own way of levelling. What would go wrong silently: XP or a party level above the character
// read as readiness (they are only the DM's cue), or a held level worded by the wrong rule.
describe("loadPartyMember: whether the character may level up", () => {
  let fake: SupabaseFake;
  const load = () => loadPartyMember(fake.client as unknown as SupabaseClient, "c1", "m1");

  function setup(o: { unspent?: number; xpRule?: boolean; xp?: number; partyLevel?: number | null }) {
    fake = createSupabaseFake();
    fake.seed("party_members", [{ id: "m1", campaign_id: "c1", name: "Wren", level: 3, unspent_levels: o.unspent ?? 0, experience_points: o.xp ?? 0, max_hp: 20, current_hp: 20 }]);
    fake.seed("campaigns", [{ id: "c1", party_level: o.partyLevel ?? null }]);
    fake.seed("campaign_rules", o.xpRule === undefined ? [] : [{ campaign_id: "c1", rule_key: "xp_levelling", enabled: o.xpRule }]);
  }

  it("a held level is told as ready, worded as a milestone when the rule row is absent", async () => {
    setup({ unspent: 1 });
    expect((await load())?.mayLevelUp).toBe("milestone");
  });

  it("a held level in an Experience campaign is worded by experience", async () => {
    setup({ unspent: 1, xpRule: true });
    expect((await load())?.mayLevelUp).toBe("experience");
  });

  // Bug: the party level (or the XP) above the character told the Narrator a level was ready that the DM had not given.
  it("a party level and XP above the character are not readiness without a held level", async () => {
    setup({ unspent: 0, partyLevel: 9 });
    expect((await load())?.mayLevelUp).toBeNull();
    setup({ unspent: 0, xpRule: true, xp: 6500 });
    expect((await load())?.mayLevelUp).toBeNull();
  });

  it("a failed read leaves the turn its character, only without the level-up line", async () => {
    setup({ unspent: 1 });
    fake.failNext("campaign_rules", { message: "down" });
    const loaded = await load();
    expect(loaded?.name).toBe("Wren");
    expect(loaded?.mayLevelUp).toBeNull();
  });
});

// The class line the Narrator reads comes from the class rows (#1291): the old column held the primary class only, so a
// Fighter 4 / Wizard 3 was told to the narrator as a Fighter.
describe("loadPartyMember: the character's classes", () => {
  function load(rows: Record<string, unknown>[]) {
    const fake = createSupabaseFake();
    fake.seed("party_members", [{ id: "m1", campaign_id: "c1", name: "Wren", level: 7, experience_points: 0, max_hp: 20, current_hp: 20 }]);
    fake.seed("campaigns", [{ id: "c1", party_level: null }]);
    fake.seed("campaign_rules", []);
    fake.seed("character_classes", rows);
    return loadPartyMember(fake.client as unknown as SupabaseClient, "c1", "m1");
  }
  const row = (party_member_id: string, class_name: string, levels: number, is_primary: boolean, subclass_name: string | null = null) =>
    ({ party_member_id, class_name, subclass_name, levels, is_primary, sort_order: is_primary ? 0 : 1 });

  it("names every class with its levels for a multiclass character, and none from another character's rows", async () => {
    const out = await load([row("m1", "Wizard", 3, false), row("m1", "Fighter", 4, true), row("m2", "Rogue", 9, true)]);
    expect(out?.className).toBe("Fighter 4 / Wizard 3");
    expect(out?.subclass).toBeNull();
  });

  it("gives one class with its subclass, and a classless character neither", async () => {
    const one = await load([row("m1", "Fighter", 7, true, "Champion")]);
    expect([one?.className, one?.subclass]).toEqual(["Fighter", "Champion"]);
    const none = await load([]);
    expect([none?.className, none?.subclass]).toEqual([null, null]);
  });
});

// The hit points the Narrator is told are the maximum the rules give, never the stored hit dice number, and the current never above it.
describe("loadPartyMember: hit points", () => {
  const toughness = { feature: { id: "dwarven-toughness", name: "Dwarven Toughness" }, mechanics: { passive: [{ kind: "hp_max", add: [{ kind: "level", of: "character", per: 1 }] }] } };
  function load(row: Record<string, unknown>) {
    const fake = createSupabaseFake();
    fake.seed("party_members", [{ id: "m1", campaign_id: "c1", name: "Wren", level: 5, experience_points: 0, max_hp: 40, current_hp: 40, conditions: [], ...row }]);
    fake.seed("campaigns", [{ id: "c1", party_level: null }]);
    fake.seed("campaign_rules", []);
    return loadPartyMember(fake.client as unknown as SupabaseClient, "c1", "m1");
  }

  it("adds what the features give, and halves it under 2014 Exhaustion 4", async () => {
    h.features = [toughness];
    expect((await load({}))?.hitPoints).toEqual({ current: 40, max: 45 });
    expect((await load({ current_hp: 44, conditions: [{ name: "Exhaustion", level: 4 }] }))?.hitPoints).toEqual({ current: 22, max: 22 });
    h.features = [];
  });
});
