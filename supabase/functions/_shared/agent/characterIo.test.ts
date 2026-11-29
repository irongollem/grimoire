import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseFake, type SupabaseFake } from "@/test/supabaseFake";
import { loadPartyMember } from "./characterIo";

// Whether the Narrator is told the played character may level up (#1021 row 27) is read by the campaign's own way of
// levelling, as the sheet reads it. What would go wrong silently: a milestone campaign told by XP (or the reverse), or
// another campaign's party level counted.
describe("loadPartyMember: whether the character may level up", () => {
  let fake: SupabaseFake;
  const load = () => loadPartyMember(fake.client as unknown as SupabaseClient, "c1", "m1");

  /** Seeds once per test: the fake adds rows on every seed. Campaign c2 is another campaign at a higher level. */
  function setup(o: { partyLevel: number | null; xpRule?: boolean; xp?: number }) {
    fake = createSupabaseFake();
    fake.seed("party_members", [{ id: "m1", campaign_id: "c1", name: "Wren", level: 3, experience_points: o.xp ?? 0, max_hp: 20, current_hp: 20 }]);
    fake.seed("campaigns", [
      { id: "c1", party_level: o.partyLevel },
      { id: "c2", party_level: 9 },
    ]);
    fake.seed("campaign_rules", o.xpRule === undefined ? [] : [{ campaign_id: "c1", rule_key: "xp_levelling", enabled: o.xpRule }]);
  }

  it("with no rule row the campaign levels by milestone, and a party level above the character makes it ready", async () => {
    setup({ partyLevel: 4 });
    expect((await load())?.mayLevelUp).toBe("milestone");
  });

  it("another campaign's party level does not count", async () => {
    setup({ partyLevel: null });
    expect((await load())?.mayLevelUp).toBeNull();
  });

  it("an Experience campaign reads the character's XP and ignores the party level", async () => {
    setup({ partyLevel: 9, xpRule: true });
    expect((await load())?.mayLevelUp).toBeNull();
    // PHB 2014 advancement: 2,700 XP is 4th level.
    setup({ partyLevel: 9, xpRule: true, xp: 2700 });
    expect((await load())?.mayLevelUp).toBe("experience");
  });

  it("a failed read leaves the turn its character, only without the level-up line", async () => {
    setup({ partyLevel: 4 });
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
