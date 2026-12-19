import { describe, expect, it } from "vitest";
import { buildMarkdownVault, collectMentionedMonsterIds, type MarkdownVaultInput } from "./markdownVault";
import type { Npc } from "@/types/npc.types";
import type { Location } from "@/types/location.types";
import type { Faction } from "@/types/faction.types";
import type { Note } from "@/types/notes.types";
import type { PartyMember } from "@/types/party.types";
import type { CharacterClass } from "@/types/multiclass.types";
import type { Quest, QuestObjective } from "@/types/quest.types";
import { NO_PLAN } from "@/test/sessionPlan";

function tiptapDoc(text: string): string {
  return JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
}

function mentionDoc(id: string, entityType: string): string {
  return JSON.stringify({
    type: "doc",
    content: [{
      type: "paragraph",
      content: [
        { type: "text", text: "See " },
        { type: "entityMention", attrs: { id, entityType } },
        { type: "text", text: "." },
      ],
    }],
  });
}

function baseInput(overrides: Partial<MarkdownVaultInput> = {}): MarkdownVaultInput {
  return {
    campaignName: "Curse of the Ashen Vale",
    exportedAt: new Date("2026-09-28T12:00:00.000Z"),
    npcs: [],
    locations: [],
    factions: [],
    quests: [],
    questObjectives: [],
    partyMembers: [],
    classRows: [],
    notes: [],
    sessions: [],
    ...overrides,
  };
}

function npc(over: Partial<Npc> = {}): Npc {
  return {
    id: "npc-1",
    user_id: "u1",
    demo_source: null,
    relevance: 0,
    ai_provenance: null,
    portrait_focal_point: null,
    disguise_portrait_focal_point: null,
    campaign_id: "c1",
    name: "Elminster",
    race: "Human",
    alignment: null,
    size: "medium",
    age: null,
    born_year: null,
    born_month: null,
    born_day: null,
    died_year: null,
    died_month: null,
    died_day: null,
    occupation: "Sage",
    location_id: null,
    appearance: tiptapDoc("A grey-bearded old man."),
    personality: tiptapDoc("Wry and forgetful."),
    voice: null,
    speech_voice_id: null,
    backstory: null,
    notes: null,
    status: "alive",
    relationship: "friendly",
    portrait_url: null,
    cutout_url: null,
    disguise_name: null,
    disguise_portrait_url: null,
    is_revealed: true,
    tags: ["wizard", "shadowdale"],
    stat_block: null,
    linked_monster_id: null,
    scriptorium_doc_id: null,
    audience: "nobody",
    audience_members: [],
    player_visible_fields: [],
    unmasked_at: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...over,
  };
}

function partyMember(over: Partial<PartyMember> = {}): PartyMember {
  return {
    id: "pm-1",
    user_id: "u1",
    owner_user_id: null,
    is_dm_managed: false,
    ruleset: "2014",
    campaign_id: "c1",
    name: "Aria Stormwind",
    player_name: "Sam",
    level: 5,
    unspent_levels: 0,
    subrace: null,
    species_id: null,
    disguise_species_id: null,
    disguise_subrace: null,
    background_id: null,
    max_hp: 40,
    current_hp: 40,
    temp_hp: 0,
    speed: 30,
    initiative_bonus: 2,
    current_initiative: null,
    str: 16, dex: 14, con: 14, int: 10, wis: 10, cha: 10,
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
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  ...over,
  };
}

function location(over: Partial<Location> = {}): Location {
  return {
    id: "loc-1",
    user_id: "u1",
    campaign_id: "c1",
    parent_id: null,
    name: "Shadowdale",
    location_type: "region",
    climate: null,
    terrain: null,
    description: null,
    notes: null,
    tags: [],
    image_url: null,
    map_url: null,
    map_pins: [],
    is_map_shared: false,
    audience: "nobody",
    audience_members: [],
    player_summary: null,
    is_description_shared: false,
    is_npcs_shared: false,
    is_inventory_shared: false,
    npc_owner_id: null,
    related_location_ids: [],
    source_map_id: null,
    book_nook_id: null,
    is_battle_map: false,
    grid_calibration: null,
    map_layer_url: null,
    map_layer_stand_url: null,
    map_layer_stand_live_url: null,
    map_layer_calibration: null,
    map_live: null,
    map_motion: null,
    map_scale: null,
    map_recipe: null,
    plan_size: null,
    era_start: null,
    era_end: null,
    audio_theme: null,
    sort_order: null,
    map_published_rev: null,
    is_level: false,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...over,
  };
}

function faction(over: Partial<Faction> = {}): Faction {
  return {
    id: "fac-1",
    user_id: "u1",
    demo_source: null,
    setting_source: null,
    ai_provenance: null,
    campaign_id: "c1",
    name: "The Harpers",
    faction_type: "Secret Society",
    description: tiptapDoc("A network of do-gooders."),
    emblem_url: null,
    alignment: "Neutral Good",
    audience: "nobody",
    audience_members: [],
    tags: ["heroes"],
    party_standing: "indifferent",
    descent: null,
    succession_note: "",
    seat_location_id: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...over,
  };
}

describe("buildMarkdownVault — file layout", () => {
  it("writes one file per entity under its folder, plus a root README", () => {
    const files = buildMarkdownVault(baseInput({ npcs: [npc()] }));
    expect(Object.keys(files)).toEqual(expect.arrayContaining(["NPCs/Elminster.md", "README.md"]));
  });

  it("sanitizes and dedupes file names within a folder", () => {
    const files = buildMarkdownVault(baseInput({
      npcs: [
        npc({ id: "npc-1", name: "Bandit" }),
        npc({ id: "npc-2", name: "Bandit" }),
        npc({ id: "npc-3", name: "Who/What?" }),
      ],
    }));
    expect(files["NPCs/Bandit.md"]).toBeDefined();
    expect(files["NPCs/Bandit (2).md"]).toBeDefined();
    expect(files["NPCs/WhoWhat.md"]).toBeDefined();
  });
});

describe("buildMarkdownVault — NPC frontmatter and body", () => {
  it("renders frontmatter fields and converted rich-text sections", () => {
    const files = buildMarkdownVault(baseInput({ npcs: [npc({ backstory: tiptapDoc("Born in Shadowdale."), notes: tiptapDoc("Is secretly a lich.") })] }));
    const md = files["NPCs/Elminster.md"];
    expect(md).toContain('type: "npc"');
    expect(md).toContain('grimoire_id: "npc-1"');
    expect(md).toContain('race: "Human"');
    expect(md).toContain('occupation: "Sage"');
    expect(md).toContain('status: "alive"');
    expect(md).toContain("tags:\n  - \"wizard\"\n  - \"shadowdale\"");
    expect(md).toContain("# Elminster");
    expect(md).toContain("## Appearance\n\nA grey-bearded old man.");
    expect(md).toContain("## Personality\n\nWry and forgetful.");
    // The vault is the DM's own copy of the campaign: the notes only they read go with it.
    expect(md).toContain("## Backstory\n\nBorn in Shadowdale.");
    expect(md).toContain("## DM Notes\n\nIs secretly a lich.");
  });

  it("skips a section for a field with no content", () => {
    const files = buildMarkdownVault(baseInput({ npcs: [npc({ backstory: null, notes: null })] }));
    const md = files["NPCs/Elminster.md"];
    expect(md).not.toContain("## Backstory");
    expect(md).not.toContain("## DM Notes");
  });
});

describe("buildMarkdownVault — @mentions become wikilinks", () => {
  it("resolves a mention of an exported NPC to its assigned file name", () => {
    const files = buildMarkdownVault(baseInput({
      npcs: [
        npc({ id: "npc-1", name: "Elminster", appearance: null }),
        npc({ id: "npc-2", name: "Bandit", appearance: mentionDoc("npc-1", "npc") }),
      ],
    }));
    expect(files["NPCs/Bandit.md"]).toContain("See [[NPCs/Elminster|Elminster]].");
  });

  it("resolves a mention against the entity's deduped file name, not its raw name", () => {
    const files = buildMarkdownVault(baseInput({
      npcs: [
        npc({ id: "npc-1", name: "Bandit", appearance: null }),
        npc({ id: "npc-2", name: "Bandit", appearance: null }),
        npc({ id: "npc-3", name: "Witness", appearance: mentionDoc("npc-2", "npc") }),
      ],
    }));
    // npc-2 is the second "Bandit" processed, so it was deduped to "Bandit (2)".
    expect(files["NPCs/Witness.md"]).toContain("See [[NPCs/Bandit (2)|Bandit (2)]].");
  });

  it("resolves a monster mention through the caller-supplied monsterNames map", () => {
    const files = buildMarkdownVault(baseInput({
      npcs: [npc({ appearance: mentionDoc("mon-1", "monster") })],
      monsterNames: { "mon-1": "Owlbear" },
    }));
    expect(files["NPCs/Elminster.md"]).toContain("See Owlbear.");
  });

  it("renders '???' for a monster mention whose id isn't in the monsterNames map", () => {
    const files = buildMarkdownVault(baseInput({
      npcs: [npc({ appearance: mentionDoc("mon-1", "monster") })],
    }));
    expect(files["NPCs/Elminster.md"]).toContain("See ???.");
  });

  it("renders the whole-party sentinel mention as prose, not a link", () => {
    const files = buildMarkdownVault(baseInput({
      npcs: [npc({ appearance: mentionDoc("party-group", "party") })],
    }));
    expect(files["NPCs/Elminster.md"]).toContain("See the party.");
  });

  it("renders '???' for a mention id that isn't in the export (stale/deleted)", () => {
    const files = buildMarkdownVault(baseInput({
      npcs: [npc({ appearance: mentionDoc("npc-ghost", "npc") })],
    }));
    expect(files["NPCs/Elminster.md"]).toContain("See ???.");
  });

  it("resolves a party-member mention (entityType 'player') to the Party folder's file name", () => {
    const pm = partyMember();
    const files = buildMarkdownVault(baseInput({
      partyMembers: [pm],
      npcs: [npc({ appearance: mentionDoc("pm-1", "player") })],
    }));
    expect(files["Party/Aria Stormwind.md"]).toContain('type: "party_member"');
    expect(files["Party/Aria Stormwind.md"]).toContain("level: 5");
    expect(files["NPCs/Elminster.md"]).toContain("See [[Party/Aria Stormwind|Aria Stormwind]].");
  });
});

describe("buildMarkdownVault — a party member's class", () => {
  const row = (over: Partial<CharacterClass>): CharacterClass => ({
    id: "cc", party_member_id: "pm-1", class_name: "Fighter", class_definition_id: "def-fighter",
    class_definition_kind: "system", subclass_name: null, subclass_definition_id: null,
    subclass_variant: null, levels: 5, is_primary: true, hit_dice_used: 0, sort_order: 0, created_at: "", updated_at: "", class_feature_map: null, subclass_feature_map: null, ...over,
  });
  const file = (classRows: CharacterClass[]) =>
    buildMarkdownVault(baseInput({ partyMembers: [partyMember()], classRows }))["Party/Aria Stormwind.md"]!;

  it("writes both classes of a multiclass character, and no single subclass (#1284)", () => {
    const md = file([row({ levels: 4 }), row({ id: "cc2", class_name: "Wizard", levels: 3, is_primary: false, sort_order: 1, subclass_name: "Evocation" })]);
    expect(md).toContain('class: "Fighter 4 / Wizard 3"');
    expect(md).not.toContain("subclass:");
  });

  it("writes the subclass of a single-class character", () => {
    const md = file([row({ subclass_name: "Champion" })]);
    expect(md).toContain('class: "Fighter"');
    expect(md).toContain('subclass: "Champion"');
  });

  it("writes no class for a character with no class rows", () => {
    expect(file([])).not.toContain("class:");
  });
});

describe("buildMarkdownVault — Locations", () => {
  it("links a location's parent as a wikilink when the parent is also exported", () => {
    const files = buildMarkdownVault(baseInput({
      locations: [
        location({ id: "loc-1", name: "Shadowdale", parent_id: null }),
        location({ id: "loc-2", name: "Shadowvale", parent_id: "loc-1" }),
      ],
    }));
    expect(files["Locations/Shadowvale.md"]).toContain('parent: "[[Locations/Shadowdale|Shadowdale]]"');
    expect(files["Locations/Shadowdale.md"]).not.toContain("parent:");
  });

  it("resolves a mention of an exported location to its file", () => {
    const files = buildMarkdownVault(baseInput({
      locations: [location({ id: "loc-1", name: "Shadowdale" })],
      npcs: [npc({ appearance: mentionDoc("loc-1", "location") })],
    }));
    expect(files["NPCs/Elminster.md"]).toContain("See [[Locations/Shadowdale|Shadowdale]].");
  });

  it("renders the description section from Tiptap JSON", () => {
    const files = buildMarkdownVault(baseInput({
      locations: [location({ description: tiptapDoc("A quiet dale.") })],
    }));
    expect(files["Locations/Shadowdale.md"]).toContain("## Description\n\nA quiet dale.");
  });
});

describe("buildMarkdownVault — Factions", () => {
  it("resolves a mention of an exported faction to its file", () => {
    const files = buildMarkdownVault(baseInput({
      factions: [faction({ id: "fac-1", name: "The Harpers" })],
      npcs: [npc({ appearance: mentionDoc("fac-1", "faction") })],
    }));
    expect(files["NPCs/Elminster.md"]).toContain("See [[Factions/The Harpers|The Harpers]].");
  });

  it("renders faction frontmatter and description", () => {
    const files = buildMarkdownVault(baseInput({ factions: [faction()] }));
    const md = files["Factions/The Harpers.md"];
    expect(md).toContain('faction_type: "Secret Society"');
    expect(md).toContain('alignment: "Neutral Good"');
    expect(md).toContain("## Description\n\nA network of do-gooders.");
  });
});

describe("buildMarkdownVault — Quests", () => {
  function quest(over: Partial<Quest> = {}): Quest {
    return {
      id: "q-1",
      user_id: "u1",
      demo_source: null,
      ai_provenance: null,
      campaign_id: "c1",
      parent_quest_id: null,
      arc_id: null,
      title: "The Ashen Vale",
      summary: "Find the source of the ash storms.",
      dm_content: null,
      status: "active",
      giver_npc_id: null,
      location_id: null,
      tags: [],
      started_at: null,
      resolved_at: null,
      entry_beat_id: null, xp_reward: null, xp_awarded_at: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
      ...over,
    };
  }
  function objective(over: Partial<QuestObjective> = {}): QuestObjective {
    return {
      id: "obj-1",
      quest_id: "q-1",
      description: "Reach the vale",
      status: "pending",
      sort_order: 0,
      due_year: null,
      due_month: null,
      due_day: null,
      ...over,
    };
  }

  it("renders the summary and objectives list, sorted by sort_order", () => {
    const files = buildMarkdownVault(baseInput({
      quests: [quest()],
      questObjectives: [
        objective({ id: "obj-2", description: "Second", sort_order: 1, status: "complete" }),
        objective({ id: "obj-1", description: "First", sort_order: 0, status: "pending" }),
      ],
    }));
    const md = files["Quests/The Ashen Vale.md"];
    expect(md).toContain('status: "active"');
    expect(md).toContain("## Summary\n\nFind the source of the ash storms.");
    const objIdx1 = md.indexOf("First");
    const objIdx2 = md.indexOf("Second");
    expect(objIdx1).toBeGreaterThan(-1);
    expect(objIdx2).toBeGreaterThan(objIdx1);
    expect(md).toContain("**Complete:** Second");
  });

  it("links a sub-quest's parent quest", () => {
    const files = buildMarkdownVault(baseInput({
      quests: [
        quest({ id: "q-1", title: "Main Quest" }),
        quest({ id: "q-2", title: "Side Quest", parent_quest_id: "q-1" }),
      ],
    }));
    expect(files["Quests/Side Quest.md"]).toContain('parent: "[[Quests/Main Quest|Main Quest]]"');
  });

  it("lists only a quest's own objectives", () => {
    const files = buildMarkdownVault(baseInput({
      quests: [quest({ id: "q-1", title: "Main Quest" }), quest({ id: "q-2", title: "Side Quest" })],
      questObjectives: [objective({ id: "o1", quest_id: "q-1", description: "Mine" }), objective({ id: "o2", quest_id: "q-2", description: "Theirs" })],
    }));
    expect(files["Quests/Main Quest.md"]).toContain("Mine");
    expect(files["Quests/Main Quest.md"]).not.toContain("Theirs");
  });

  it("omits the Objectives section when there are none", () => {
    const files = buildMarkdownVault(baseInput({ quests: [quest()], questObjectives: [] }));
    expect(files["Quests/The Ashen Vale.md"]).not.toContain("## Objectives");
  });
});

describe("buildMarkdownVault — Notes", () => {
  function note(over: Partial<Note> = {}): Note {
    return {
      id: "note-1",
      user_id: "u1",
      demo_source: null,
      ai_provenance: null,
      reading_at: null,
      reading_chars: null,
      reading_hash: null,
      reading_voice: null,
      campaign_id: "c1",
      title: "Session 3 recap",
      content: tiptapDoc("The party arrived at the vale."),
      tags: ["recap"],
      session_id: "s3",
      is_pinned: false,
      audience: "nobody", audience_members: [],
      session_start_year: null,
      session_start_month: null,
      session_start_day: null,
      session_end_year: null,
      session_end_month: null,
      session_end_day: null,
      session_real_date: null,
      linked_calendar_event_id: null,
      sort_order: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
      ...over,
    };
  }

  const SESSION = {
    id: "s3", campaign_id: "c1", user_id: "u1", number: 3, title: "The Vale",
    played_on: null, started_at: null, ended_at: null, ...NO_PLAN,
    created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
  };

  it("renders frontmatter naming the linked session and the converted body", () => {
    const files = buildMarkdownVault(baseInput({ notes: [note()], sessions: [SESSION] }));
    const md = files["Notes/Session 3 recap.md"];
    expect(md).not.toContain("category:");
    expect(md).toContain("session: 3");
    expect(md).toContain('session_title: "The Vale"');
    expect(md).toContain("The party arrived at the vale.");
  });

  it("finds the monsters a note mentions, so their names are fetched", () => {
    const ids = collectMentionedMonsterIds({ npcs: [], locations: [], factions: [], partyMembers: [], notes: [note({ content: mentionDoc("m-note", "monster") })] });
    expect(ids).toEqual(["m-note"]);
  });

  it("names session zero: the number 0 is a session, not an absence", () => {
    const files = buildMarkdownVault(baseInput({ notes: [note()], sessions: [{ ...SESSION, number: 0 }] }));
    expect(files["Notes/Session 3 recap.md"]).toContain("session: 0");
  });

  it("omits the session fields when the note links none", () => {
    const files = buildMarkdownVault(baseInput({ notes: [note({ session_id: null })], sessions: [SESSION] }));
    expect(files["Notes/Session 3 recap.md"]).not.toContain("session:");
    expect(files["Notes/Session 3 recap.md"]).not.toContain("session_title");
  });
});

describe("buildMarkdownVault — README", () => {
  it("names the campaign, the export date, and explains the two export formats", () => {
    const files = buildMarkdownVault(baseInput({ npcs: [npc()] }));
    const readme = files["README.md"];
    expect(readme).toContain("Curse of the Ashen Vale");
    expect(readme).toContain("2026-09-28");
    expect(readme).toContain(".grimoire-backup");
    expect(readme).toContain("[[NPCs/Elminster|Elminster]]");
  });

  it("omits a folder's section entirely when the campaign has none of that entity", () => {
    const files = buildMarkdownVault(baseInput());
    expect(files["README.md"]).not.toContain("## NPCs");
  });
});

describe("collectMentionedMonsterIds", () => {
  it("finds a monster mention nested inside an NPC's rich-text field", () => {
    const ids = collectMentionedMonsterIds(baseInput({
      npcs: [npc({ appearance: mentionDoc("mon-1", "monster") })],
    }));
    expect(ids).toEqual(["mon-1"]);
  });

  it("dedupes the same monster id mentioned in more than one field/entity", () => {
    const ids = collectMentionedMonsterIds(baseInput({
      npcs: [
        npc({ id: "npc-1", appearance: mentionDoc("mon-1", "monster") }),
        npc({ id: "npc-2", personality: mentionDoc("mon-1", "monster") }),
      ],
    }));
    expect(ids).toEqual(["mon-1"]);
  });

  it("finds monster mentions in a location, a faction, a party member and a note, not only in NPCs", () => {
    const base = { npcs: [], locations: [], factions: [], partyMembers: [], notes: [] };
    const loc = collectMentionedMonsterIds({ ...base, locations: [location({ description: mentionDoc("m-loc", "monster") })] });
    const fac = collectMentionedMonsterIds({ ...base, factions: [faction({ description: mentionDoc("m-fac", "monster") })] });
    const pc = collectMentionedMonsterIds({ ...base, partyMembers: [partyMember({ bonds: mentionDoc("m-pc", "monster") })] });
    expect([loc, fac, pc]).toEqual([["m-loc"], ["m-fac"], ["m-pc"]]);
  });

  it("ignores non-monster mentions", () => {
    const ids = collectMentionedMonsterIds(baseInput({
      npcs: [npc({ appearance: mentionDoc("npc-2", "npc") })],
    }));
    expect(ids).toEqual([]);
  });
});
