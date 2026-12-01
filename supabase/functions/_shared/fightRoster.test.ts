import { BARBARIAN_UNARMORED_DEFENSE_EFFECT, JACK_OF_ALL_TRADES_EFFECT } from "../../../src/rules/features/catalogue/passives.ts";
import type { GrantedFeature } from "../../../src/rules/features/characterFeatures.ts";
import { beforeEach, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseFake, type SupabaseFake } from "@/test/supabaseFake";
import type { Item } from "@/types/item.types";
import type { Monster } from "@/types/monster.types";
import type { NpcListRow } from "@/types/npc.types";
import type { PartyMember } from "@/types/party.types";
import type { RunCombatant, WildshapeState } from "@/types/encounter.types";
import { attackedArmorClass } from "@/rules/fight/targeting";
import { emptyDefenses } from "@/types/statBlock.types";
import { assembleRoster, loadRoster, type RosterEncounter, type RosterRows } from "./fightRoster";

const member = (id: string, over: Partial<PartyMember> = {}): PartyMember =>
  ({
    id, campaign_id: "c1", name: id, ruleset: "2014", current_hp: 10, max_hp: 10, temp_hp: 0, conditions: [], curses: [],
    death_save_successes: 0, death_save_failures: 0, str: 10, dex: 14, con: 12, int: 10, wis: 10, cha: 10, portrait_url: null, portrait_focal_point: null,
    wildshape_state: null, species_id: null, subrace: null, initiative_bonus: 0, proficiency_bonus: 2, level: 5, unspent_levels: 0, class_choices: {}, level_choices: {}, sort_order: 0,
    ai_speaks: false, ...over,
  }) as unknown as PartyMember;

const statBlock = (over: Partial<Monster["stat_block"]> = {}): Monster["stat_block"] =>
  ({ armor_class: 13, hit_points: "2d8+2", speed: "30 ft.", str: 10, dex: 14, con: 12, int: 6, wis: 10, cha: 8, challenge_rating: "1", defenses: emptyDefenses(), ...over });

const monster = (id: string, over: Partial<Monster> = {}): Monster =>
  ({ id, user_id: "dm", campaign_id: null, name: id, size: "medium", stat_block: statBlock(), image_url: null, cutout_url: null, portrait_focal_point: null, ...over }) as unknown as Monster;

const npc = (id: string, over: Partial<NpcListRow> = {}): NpcListRow =>
  ({
    id, name: id, stat_block: null, portrait_url: null, portrait_focal_point: null, cutout_url: null, size: "medium", location_id: null,
    disguise_name: null, disguise_portrait_url: null, disguise_portrait_focal_point: null, is_revealed: false, unmasked_at: null, ...over,
  }) as unknown as NpcListRow;

const encounter = (over: Partial<RosterEncounter> = {}): RosterEncounter => ({
  party_member_ids: [], companion_ids: [], party_member_factions: {}, location_id: "room",
  combatants: [{ id: "def-1", monster_id: "goblin", npc_id: null, count: 1, faction_id: "enemy", custom_name: null }],
  ...over,
});

const rows = (over: Partial<RosterRows> = {}): RosterRows => ({
  encounter: encounter({ party_member_ids: ["nessa", "tam"] }),
  party: [member("nessa"), member("tam")],
  memorials: [],
  companions: [],
  monsters: [monster("goblin")],
  npcs: [],
  species: [],
  wornGear: {},
  granted: {},
  ...over,
});

const playerIds = (r: ReturnType<typeof assembleRoster>) => r.combatants.filter((c) => c.party_member_id).map((c) => c.party_member_id);

describe("assembleRoster: who is fielded", () => {
  // Bug: a character on the memorial wall fighting (the table reads their sheet as alive), or a restored one left out for ever.
  it("leaves out a member whose memorial is in effect and keeps one who was restored", () => {
    const r = assembleRoster(rows({
      memorials: [{ party_member_id: "nessa", restored_at: null }, { party_member_id: "tam", restored_at: "2026-11-01T00:00:00Z" }],
    }), null);
    expect(playerIds(r)).toEqual(["tam"]);
  });

  // Bug: the AI table fielding every party member the encounter lists (another player's sheet handed to a solo player), or leaving out
  // the allies the AI plays, or leaving the room's characters off the field.
  it("fields the played member and the AI's allies only, with the room's NPCs beside them", () => {
    const r = assembleRoster(rows({
      encounter: encounter({ party_member_ids: ["nessa", "tam", "ori"] }),
      party: [member("nessa"), member("tam", { ai_speaks: true }), member("ori")],
      npcs: [npc("innkeeper", { location_id: "room" }), npc("away", { location_id: "elsewhere" })],
    }), "nessa");
    expect(playerIds(r)).toEqual(["nessa", "tam"]);
    const helpers = r.combatants.filter((c) => c.instance_id.startsWith("b-"));
    expect(helpers.map((c) => c.npc_id)).toEqual(["innkeeper"]);
    expect(helpers[0]).toMatchObject({ bystander: true, faction_id: "players" });
  });

  // Bug: the DM's own fight pulling in the room's characters (the browser added bystanders only for the AI table), or dropping party members.
  it("fields the encounter's party and no bystanders in a DM's own fight", () => {
    const r = assembleRoster(rows({ npcs: [npc("innkeeper", { location_id: "room" })] }), null);
    expect(playerIds(r)).toEqual(["nessa", "tam"]);
    expect(r.combatants.some((c) => c.instance_id.startsWith("b-"))).toBe(false);
  });

  // Bug: a played member who has fallen taking a seat at the table.
  it("refuses a played member who is on the wall", () => {
    expect(() => assembleRoster(rows({ memorials: [{ party_member_id: "nessa", restored_at: null }] }), "nessa")).toThrow(/not an active member/);
  });
});

describe("assembleRoster: the numbers a combatant carries", () => {
  const sheet: Item = { id: "mail", user_id: "u", name: "Chain Mail", item_type: "armor", armor: { kind: "body", category: "heavy", base: 16, dex: "none" }, mechanics: {}, conceptual_key: "chain_mail" } as unknown as Item;
  const gear = { slot: "body" as const, attuned: false, equipped: true, identified: true, item: sheet };
  const beast: WildshapeState = { monster_id: "bear", beast_name: "Bear", beast_image_url: null, beast_hp: 34, beast_max_hp: 34, beast_ac: "11", beast_dex: 10 };

  // Bug: playerArmorClass used in the roster: a Wild Shaped druid's combatant would start with the beast's AC in `ac`, and `wildshape`
  // would then apply it a second time (or never restore the druid's own). The rule: `ac` is the gear's (chain mail, 16), the form rides alongside.
  it("gives a member in Wild Shape the armour class of their gear, with the form beside it", () => {
    const r = assembleRoster(rows({
      encounter: encounter({ party_member_ids: ["nessa"] }),
      party: [member("nessa", { wildshape_state: beast })],
      wornGear: { nessa: [gear] },
    }), null);
    expect(r.combatants[0]).toMatchObject({ ac: "16", wildshape: { beast_ac: "11" } });
  });

  // Bug: the gear of one member counted for another (keyed wrongly): tam wears nothing, so 10 + Dex 14 (+2).
  it("works each member's armour class from their own gear", () => {
    const r = assembleRoster(rows({ wornGear: { nessa: [gear] } }), null);
    expect(r.combatants.filter((c) => c.party_member_id).map((c) => c.ac)).toEqual(["16", "12"]);
  });

  // #1284: AC read the primary class only, so a Fighter 3 / Barbarian 2 lost Unarmored Defense (10 + Dex + Con). The AC now reads the features
  // the member holds, so what gives it is the feature and not the class's name; a member without it is the plain 10 + Dex.
  it("gives a character the Unarmored Defense they hold, whichever class granted it", () => {
    const ud = {
      feature: { id: "ud", name: "Unarmored Defense" },
      mechanics: { passive: [BARBARIAN_UNARMORED_DEFENSE_EFFECT] },
      grant: { kind: "class", className: "Barbarian", subclassName: null, classLevel: 2, levelsGained: [1] },
      scalingValue: null,
    } as unknown as GrantedFeature;
    const r = assembleRoster(rows({
      party: [{ ...member("nessa"), dex: 14, con: 16 }, { ...member("tam"), dex: 14, con: 16 }],
      granted: { nessa: [ud], tam: [] },
    }), null);
    expect(r.combatants.filter((c) => c.party_member_id).map((c) => c.ac)).toEqual(["15", "12"]);
  });

  // Bug caught: the roster's AC worked out without the member's conditions, so a character who started the fight under Mage Armor was snapshotted at 10 + Dex.
  it("counts a spell on the character: Mage Armor makes 13 + Dex", () => {
    const r = assembleRoster(rows({
      encounter: encounter({ party_member_ids: ["nessa"] }),
      party: [member("nessa", { conditions: [{ name: "Mage Armor" }] })],
    }), null);
    expect(r.combatants[0]).toMatchObject({ ac: "15" });
  });

  it("adds Jack of All Trades to a Bard's initiative, and only to the Bard", () => {
    const joat = {
      feature: { id: "joat", name: "Jack of All Trades" },
      mechanics: { passive: [JACK_OF_ALL_TRADES_EFFECT] },
      grant: { kind: "class", className: "Bard", subclassName: null, classLevel: 2, levelsGained: [2] },
      scalingValue: null,
    } as unknown as GrantedFeature;
    const r = assembleRoster(rows({
      granted: { nessa: [joat], tam: [] },
      party: [member("nessa", { proficiency_bonus: 4 }), member("tam", { proficiency_bonus: 4 })],
    }), null);
    expect(r.combatants.filter((c) => c.party_member_id).map((c) => c.initiative_extra)).toEqual([2, 0]);
  });

  // Bug: the fight seeded the stored hit dice number, so Dwarven Toughness (and Tough, and a worn item) never reached it; or a condition the
  // character carried was baked into the seeded number and then applied again by the fight.
  it("seeds the maximum the rules give: the stored number plus the features, never a condition, per member", () => {
    const toughness = {
      feature: { id: "dwarven-toughness", name: "Dwarven Toughness" },
      mechanics: { passive: [{ kind: "hp_max", add: [{ kind: "level", of: "character", per: 1 }] }] },
      grant: { kind: "species", speciesName: "Dwarf" },
      scalingValue: null,
    } as unknown as GrantedFeature;
    const exhausted = [{ name: "Exhaustion", level: 4 }];
    const r = assembleRoster(rows({
      granted: { nessa: [toughness], tam: [toughness] },
      party: [member("nessa", { max_hp: 40, level: 5 }), member("tam", { max_hp: 40, level: 5, conditions: exhausted } as Partial<PartyMember>)],
    }), null);
    expect(r.combatants.filter((c) => c.party_member_id).map((c) => c.max_hp)).toEqual([45, 45]);
    // A member with no such feature keeps the stored number.
    expect(assembleRoster(rows({ party: [member("nessa", { max_hp: 40 }), member("tam", { max_hp: 40 })] }), null).combatants.filter((c) => c.party_member_id).map((c) => c.max_hp)).toEqual([40, 40]);
  });

  // Bug: legendary caps left empty (the lair boss never gets its pool) or given to every monster.
  it("caps legendary actions at 3 for a monster with legendary actions and none for the rest", () => {
    const legendary = monster("dragon", { stat_block: statBlock({ legendary_actions: [{ name: "Tail", description: "x" }] as never }) });
    const r = assembleRoster(rows({
      encounter: encounter({
        party_member_ids: [],
        combatants: [
          { id: "d", monster_id: "dragon", npc_id: null, count: 1, faction_id: "enemy", custom_name: null },
          { id: "g", monster_id: "goblin", npc_id: null, count: 1, faction_id: "enemy", custom_name: null },
        ],
      }),
      monsters: [legendary, monster("goblin")],
    }), null);
    expect(r.legendaryCaps).toEqual({ "m-d-0": 3 });
  });
});

describe("loadRoster: every read stays in this campaign", () => {
  let fake: SupabaseFake;
  const CAMPAIGN_MONSTER = "22222222-2222-4222-8222-222222222222";
  const load = (played: string | null, enc: RosterEncounter) =>
    loadRoster(fake.client as unknown as SupabaseClient, { campaignId: "c1", userId: "dm1", encounter: enc }, played);

  beforeEach(() => {
    fake = createSupabaseFake();
    fake.seed("campaigns", [{ id: "c1", user_id: "dm1" }]);
    fake.seed("campaign_members", []);
    fake.seed("party_members", [
      { ...member("nessa"), campaign_id: "c1" },
      { ...member("tam"), campaign_id: "c1" },
      { ...member("stranger"), campaign_id: "c2" },
    ]);
    fake.seed("character_memorials", [{ party_member_id: "nessa", campaign_id: "c1", restored_at: null }]);
    fake.seed("library_monsters", [{ id: "srd_goblin", name: "Goblin", size: "small", stat_block: statBlock(), image_url: "library.png", cutout_url: null, portrait_focal_point: null }]);
    fake.seed("library_art_overrides", [
      { kind: "monster", entry_id: "srd_goblin", user_id: "someone-else", image_url: "theirs.png", cutout_url: null, portrait_focal_point: null },
      { kind: "spell", entry_id: "srd_goblin", user_id: "dm1", image_url: "spell.png", cutout_url: null, portrait_focal_point: null },
      { kind: "monster", entry_id: "srd_goblin", user_id: "dm1", image_url: "dm1.png", cutout_url: null, portrait_focal_point: null },
    ]);
    fake.seed("monsters", [{ ...monster(CAMPAIGN_MONSTER), campaign_id: "c2", user_id: "stranger" }]);
    fake.seed("npcs", [
      { ...npc("here", { location_id: "room" }), campaign_id: "c1" },
      { ...npc("there", { location_id: "room" }), campaign_id: "c2" },
    ]);
    fake.seed("companions", []);
    fake.seed("party_inventory", []);
    fake.seed("character_classes", []);
    fake.seed("system_classes", []);
    fake.seed("custom_classes", []);
    fake.seed("custom_subclasses", []);
    fake.seed("class_features", []);
    fake.seed("species", []);
    fake.seed("library_species", []);
    fake.seed("backgrounds", []);
    fake.seed("library_backgrounds", []);
  });

  const goblinEncounter = (over: Partial<RosterEncounter> = {}) =>
    encounter({ combatants: [{ id: "d", monster_id: "srd_goblin", npc_id: null, count: 1, faction_id: "enemy", custom_name: null }], ...over });

  // Bug: the art override read without the caller's id: the service role returns every account's override, so another DM's picture
  // (or none, by row order) would be the goblin's portrait.
  it("takes the caller's own art override and never another account's", async () => {
    const r = await load(null, goblinEncounter());
    expect(r.combatants[0].portrait_url).toBe("dm1.png");
  });

  // Bug: the picture still read from the dropped canonical table, or the library row's own picture lost when the caller has no override:
  // a DM with no override must see the library row's picture. Also kind: a spell override with a monster's id must not lay over a monster.
  it("shows the library row's own picture when the caller has no override", async () => {
    // dm2 has no monster override, only a spell one under the same entry id; dm1's rows must not apply either.
    fake.seed("library_art_overrides", [{ kind: "spell", entry_id: "srd_goblin", user_id: "dm2", image_url: "spell2.png", cutout_url: null, portrait_focal_point: null }]);
    const r = await loadRoster(fake.client as unknown as SupabaseClient, { campaignId: "c1", userId: "dm2", encounter: goblinEncounter() }, null);
    expect(r.combatants[0].portrait_url).toBe("library.png");
  });

  // Bug: another campaign's party member named by the encounter turning up in this fight with their sheet.
  it("never fields a party member of another campaign", async () => {
    const r = await load(null, goblinEncounter({ party_member_ids: ["stranger"] }));
    expect(r.combatants.map((c) => c.party_member_id)).toEqual([undefined]);
  });

  // Bug: the fallen read from another campaign's memorials (or not read at all): nessa is on the wall here and is not fielded.
  it("leaves out a member on this campaign's wall", async () => {
    const r = await load(null, goblinEncounter({ party_member_ids: ["nessa"] }));
    expect(r.combatants.some((c) => c.party_member_id === "nessa")).toBe(false);
  });

  // Bug: Jack of All Trades read from a flag on the class row, or from a feature row of another campaign's author.
  describe("Jack of All Trades from the granted feature rows", () => {
    const bardRow = (map: Record<string, string[]>) => ({ party_member_id: "tam", class_name: "Bard", subclass_name: null, levels: 2, class_feature_map: map, subclass_feature_map: null });
    const joat = (id: string, owner: object) => ({ id, name: "Jack of All Trades", kind: "feature", conceptual_key: id, mechanics: { passive: [JACK_OF_ALL_TRADES_EFFECT] }, ...owner });
    const initiativeExtra = async () => (await load(null, goblinEncounter({ party_member_ids: ["tam"] }))).combatants.find((c) => c.party_member_id === "tam")!.initiative_extra;

    it("adds half the proficiency bonus when the Bard's class grants the effect", async () => {
      fake.seed("character_classes", [bardRow({ "2": ["f-joat"] })]);
      fake.seed("class_features", [joat("f-joat", { user_id: null, campaign_id: null })]);
      expect(await initiativeExtra()).toBe(1);
    });

    it("ignores a feature row that belongs to another campaign's author", async () => {
      fake.seed("character_classes", [bardRow({ "2": ["f-theirs"] })]);
      fake.seed("class_features", [joat("f-theirs", { user_id: "stranger", campaign_id: "c2" })]);
      expect(await initiativeExtra()).toBe(0);
    });

    // Bug: the loader read every class definition table again beside the rows that already carry the maps.
    it("reads no class definition table: the class rows carry their feature maps", async () => {
      fake.seed("character_classes", [bardRow({ "2": ["f-joat"] })]);
      fake.seed("class_features", [joat("f-joat", { user_id: null, campaign_id: null })]);
      await initiativeExtra();
      const read = fake.calls.map((c) => c.target);
      expect(read).toContain("character_classes");
      // The fake returns whole rows whatever is asked, so the request itself is the property: both maps are named.
      const columns = fake.calls.find((c) => c.target === "character_classes")?.columns;
      const named = (columns ?? "").split(",").map((c) => c.trim());
      expect(named).toContain("class_feature_map");
      expect(named).toContain("subclass_feature_map");
      expect(read.filter((t) => ["system_classes", "custom_classes", "custom_subclasses"].includes(t))).toEqual([]);
    });
  });

  // Bug (#911 wave 3a): a species' trait rows read in the browser but never at the edge, so what a trait carries (here the
  // same Jack of All Trades effect, which the roster turns into an initiative bonus) applied on the sheet and not in the fight.
  describe("a species' trait rows reach the fight as a class's features do", () => {
    const trait = (id: string, owner: Record<string, unknown>) => ({ id, name: "Hand of Many Trades", kind: "species_trait", conceptual_key: null, mechanics: { passive: [JACK_OF_ALL_TRADES_EFFECT] }, ...owner });
    const withSpecies = (speciesRow: Record<string, unknown>) => {
      fake.seed("party_members", [
        { ...member("nessa"), campaign_id: "c1" },
        { ...member("tam", { species_id: "srd_kin", subrace: "Deep" }), campaign_id: "c1" },
      ]);
      fake.seed("library_species", [speciesRow]);
    };
    const initiativeExtra = async () => (await load(null, goblinEncounter({ party_member_ids: ["tam"] }))).combatants.find((c) => c.party_member_id === "tam")!.initiative_extra;

    it("adds the effect a species or chosen subrace trait carries", async () => {
      withSpecies({ id: "srd_kin", size: "medium", features: {}, subraces: [{ name: "Deep", features: { "1": ["t-deep"] } }] });
      fake.seed("class_features", [trait("t-deep", { user_id: null, campaign_id: null })]);
      expect(await initiativeExtra()).toBe(1);
    });

    it("grants nothing from a subrace the character did not choose", async () => {
      withSpecies({ id: "srd_kin", size: "medium", features: {}, subraces: [{ name: "Shallow", features: { "1": ["t-deep"] } }] });
      fake.seed("class_features", [trait("t-deep", { user_id: null, campaign_id: null })]);
      expect(await initiativeExtra()).toBe(0);
    });

    it("ignores a trait row that belongs to another campaign's author", async () => {
      withSpecies({ id: "srd_kin", size: "medium", features: { "1": ["t-theirs"] }, subraces: null });
      fake.seed("class_features", [trait("t-theirs", { user_id: "stranger", campaign_id: "c2" })]);
      expect(await initiativeExtra()).toBe(0);
    });
  });

  // Bug (#911 wave 3b): a background's feature row read in the browser but never at the edge, so what it carries (here the
  // same Jack of All Trades effect, an initiative bonus) applied on the sheet and not in the fight.
  describe("a background's feature row reaches the fight as a class's features do", () => {
    const feature = (id: string, owner: Record<string, unknown>) => ({ id, name: "Hand of Many Trades", kind: "background_feature", conceptual_key: null, mechanics: { passive: [JACK_OF_ALL_TRADES_EFFECT] }, ...owner });
    const BG_ID = "33333333-3333-4333-8333-333333333333";
    const withBackground = (backgroundId: string) =>
      fake.seed("party_members", [
        { ...member("nessa"), campaign_id: "c1" },
        { ...member("tam", { background_id: backgroundId } as Partial<PartyMember>), campaign_id: "c1" },
      ]);
    const initiativeExtra = async () => (await load(null, goblinEncounter({ party_member_ids: ["tam"] }))).combatants.find((c) => c.party_member_id === "tam")!.initiative_extra;

    it("adds the effect a library background's feature carries", async () => {
      withBackground("srd_hermit");
      fake.seed("library_backgrounds", [{ id: "srd_hermit", name: "Hermit", features: { "1": ["bf"] } }]);
      fake.seed("class_features", [feature("bf", { user_id: null, campaign_id: null })]);
      expect(await initiativeExtra()).toBe(1);
    });

    it("adds the effect of a background a DM of this campaign owns", async () => {
      withBackground(BG_ID);
      fake.seed("backgrounds", [{ id: BG_ID, user_id: "dm1", name: "Hermit", features: { "1": ["bf"] } }]);
      fake.seed("class_features", [feature("bf", { user_id: "dm1", campaign_id: null })]);
      expect(await initiativeExtra()).toBe(1);
    });

    it("ignores a background that belongs to another account, and a feature row of another campaign's author", async () => {
      withBackground(BG_ID);
      fake.seed("backgrounds", [{ id: BG_ID, user_id: "stranger", name: "Theirs", features: { "1": ["bf"] } }]);
      fake.seed("class_features", [feature("bf", { user_id: "dm1", campaign_id: null })]);
      expect(await initiativeExtra()).toBe(0);
      fake.seed("backgrounds", [{ id: BG_ID, user_id: "dm1", name: "Mine", features: { "1": ["bf2"] } }]);
      fake.seed("class_features", [feature("bf2", { user_id: "stranger", campaign_id: "c2" })]);
      expect(await initiativeExtra()).toBe(0);
    });
  });

  // Bug: the room's NPCs read without the campaign: another campaign's character in the same-named room joins the party's side.
  it("seats the room's characters of this campaign only", async () => {
    const r = await load("tam", goblinEncounter({ party_member_ids: ["tam"] }));
    expect(r.combatants.filter((c) => c.instance_id.startsWith("b-")).map((c) => c.npc_id)).toEqual(["here"]);
  });

  // Bug: a custom monster of another campaign (and another account) named in the encounter turning up as a combatant.
  it("does not resolve another account's custom monster", async () => {
    const r = await load(null, encounter({ combatants: [{ id: "d", monster_id: CAMPAIGN_MONSTER, npc_id: null, count: 1, faction_id: "enemy", custom_name: null }] }));
    expect(r.combatants).toEqual([]);
  });

  // Bug: a failed read taken for "nobody": a fight opened with an empty party.
  it("throws a failed read", async () => {
    fake.failNext("party_members", { message: "down" });
    await expect(load(null, goblinEncounter())).rejects.toThrow(/party_members/);
  });
});

describe("assembleRoster: boons are not baked into the armour class", () => {
  const boon = { name: "Shield of Faith", grants: { ac: 2 } };
  // Bug caught: the roster baked Shield of Faith's +2 into `ac` and `attackedArmorClass` added the boon again from the live conditions,
  // so the shielded hero was attacked at +4, and kept +2 after the spell ended.
  it("leaves a Shield of Faith out of the baked armour class, which an attack adds once from the live conditions", () => {
    const r = assembleRoster(rows({ encounter: encounter({ party_member_ids: ["nessa"] }), party: [member("nessa", { conditions: [boon] as PartyMember["conditions"] })] }), null);
    const c = r.combatants[0]!;
    expect(c.ac).toBe("12");
    expect(attackedArmorClass({ ...c, conditions: [boon] as RunCombatant["conditions"] })).toBe(14);
    expect(attackedArmorClass({ ...c, conditions: [] })).toBe(12);
  });
});
