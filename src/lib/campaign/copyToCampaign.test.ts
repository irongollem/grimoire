import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  rollTableCopyIds,
  buildCopyPlan,
  buildCopySetPlan,
  JOIN_TABLES_FOR_ENTITY,
  joinRowReferencedIds,
  libraryReferencedIds,
  traitReferencedIds,
  copySpeciesTraits,
  referencedIds,
  type CopyJoinTable,
  type CopySetJoinRow,
  type CopySetSourceRow,
  type ReferencedRow,
} from "./copyToCampaign";
import { BULK_SCOPE_QUERY_KEY, type BulkScopeTable } from "@/composables/campaign/useBulkCampaignScope";

const USER_ID = "user-1";
const TARGET_CAMPAIGN = "campaign-target";
const OTHER_CAMPAIGN = "campaign-other";

function refMap(rows: ReferencedRow[]): Map<string, ReferencedRow> {
  return new Map(rows.map((r) => [r.id, r]));
}

// A syntactically valid uuid-shaped id for each referenced row, since
// USER_ROW_ID/isUuid-style discriminators in this module only check the
// "8 hex chars + dash" prefix, per content_integrity.sql.
const SPELL_VISIBLE = "aaaaaaaa-0000-0000-0000-000000000001";
const SPELL_OTHER_CAMPAIGN = "bbbbbbbb-0000-0000-0000-000000000002";
const SPELL_UNREADABLE = "cccccccc-0000-0000-0000-000000000003";
const SPELL_GENERAL = "dddddddd-0000-0000-0000-000000000004";
const LIBRARY_SLUG = "srd_fireball";

const REFERENCED = refMap([
  { id: SPELL_VISIBLE, name: "Chill Touch", campaignId: TARGET_CAMPAIGN },
  { id: SPELL_OTHER_CAMPAIGN, name: "Mage Hand", campaignId: OTHER_CAMPAIGN },
  { id: SPELL_GENERAL, name: "Light", campaignId: null },
  // SPELL_UNREADABLE intentionally absent — simulates an id the copying
  // account cannot read at all (RLS hid the row).
]);

describe("buildCopyPlan — universal shape", () => {
  const TABLES: BulkScopeTable[] = [
    "items",
    "monsters",
    "species",
    "spells",
    "traps",
    "puzzle_rooms",
    "loot_tables",
    "roll_tables",
  ];

  it.each(TABLES)("strips id/created_at/updated_at and re-scopes campaign_id + user_id for %s", (table) => {
    const row = {
      id: "src-row",
      user_id: "someone-else",
      created_at: "2020-01-01",
      updated_at: "2020-01-02",
      campaign_id: OTHER_CAMPAIGN,
      name: "Whatever",
    };
    const { payload } = buildCopyPlan(table, row, TARGET_CAMPAIGN, USER_ID, new Map());
    expect(payload.id).toBeUndefined();
    expect(payload.created_at).toBeUndefined();
    expect(payload.updated_at).toBeUndefined();
    expect(payload.campaign_id).toBe(TARGET_CAMPAIGN);
    expect(payload.user_id).toBe(USER_ID);
    // The name is never suffixed — a copy lands where the original is not.
    expect(payload.name).toBe("Whatever");
  });

  it.each(TABLES)("carries image columns through unchanged for %s", (table) => {
    const row = {
      id: "src-row",
      image_url: "https://cdn.example/monster-images/user-1/abc.webp",
      mundane_image_url: "https://cdn.example/item-images/user-1/def.webp",
    };
    const { payload } = buildCopyPlan(table, row, TARGET_CAMPAIGN, USER_ID, new Map());
    expect(payload.image_url).toBe(row.image_url);
    expect(payload.mundane_image_url).toBe(row.mundane_image_url);
  });

  it.each(["items", "spells", "monsters", "species"] as BulkScopeTable[])(
    "strips source_document_key/source_record_key/source_revision for %s (not campaign-scoped unique index)",
    (table) => {
      const row = {
        id: "src-row",
        source_document_key: "srd-2014",
        source_record_key: "fireball",
        source_revision: "1",
        source_title: "SRD 5.1",
        source: "srd-2014",
      };
      const { payload } = buildCopyPlan(table, row, TARGET_CAMPAIGN, USER_ID, new Map());
      expect(payload.source_document_key).toBeUndefined();
      expect(payload.source_record_key).toBeUndefined();
      expect(payload.source_revision).toBeUndefined();
      // Attribution fields are kept on purpose.
      expect(payload.source_title).toBe("SRD 5.1");
      expect(payload.source).toBe("srd-2014");
    },
  );

});

describe("buildCopyPlan — items", () => {
  it("gives a copied [secret] block an id of its own", () => {
    const secretDoc = { type: "doc", content: [{ type: "secretBlock", attrs: { secretId: "orig-id" }, content: [] }] };
    const row = { id: "i1", description: JSON.stringify(secretDoc), content: null };
    const { payload } = buildCopyPlan("items", row, TARGET_CAMPAIGN, USER_ID, new Map());
    const copied = JSON.parse(payload.description as string).content[0].attrs.secretId;
    expect(copied).toMatch(/^[0-9a-f-]{36}$/);
    expect(copied).not.toBe("orig-id");
    expect(payload.content).toBeNull();
  });

  it("the visibility rule: target-scoped, general, other-campaign and unreadable spell_ids", () => {
    const row = { id: "i1", mechanics: { spells: [SPELL_VISIBLE, SPELL_GENERAL, SPELL_OTHER_CAMPAIGN, SPELL_UNREADABLE].map((spell_id, i) => ({ spell_id, cost: i + 1 })) } };
    const { payload, dropped } = buildCopyPlan("items", row, TARGET_CAMPAIGN, USER_ID, REFERENCED);
    // The spells the target can read stay in the item's rules, each with its own cost.
    expect(payload.mechanics).toEqual({ spells: [{ spell_id: SPELL_VISIBLE, cost: 1 }, { spell_id: SPELL_GENERAL, cost: 2 }] });
    expect(dropped).toEqual([
      {
        label: "Linked spells",
        names: ["Mage Hand", "a row you no longer have access to"],
        removedEntries: false,
        entryNoun: { singular: "linked spell", plural: "linked spells" },
      },
    ]);
  });

  it("no drop report when every reference travels", () => {
    const row = { id: "i1", mechanics: { spells: [SPELL_VISIBLE, SPELL_GENERAL].map((spell_id) => ({ spell_id, cost: 1 })) } };
    const { dropped } = buildCopyPlan("items", row, TARGET_CAMPAIGN, USER_ID, REFERENCED);
    expect(dropped).toEqual([]);
  });
});

describe("buildCopyPlan — monsters", () => {
  const LOCATIONS = refMap([
    { id: "loc-visible", name: "The Sunken Keep", campaignId: TARGET_CAMPAIGN },
    { id: "loc-other", name: "Frosthaven", campaignId: OTHER_CAMPAIGN },
  ]);

  it("clears lair_location_id and reports it when the target campaign cannot see it", () => {
    const row = { id: "m1", lair_location_id: "loc-other" };
    const { payload, dropped } = buildCopyPlan("monsters", row, TARGET_CAMPAIGN, USER_ID, LOCATIONS);
    expect(payload.lair_location_id).toBeNull();
    expect(dropped).toEqual([
      {
        label: "Lair location",
        names: ["Frosthaven"],
        removedEntries: false,
        entryNoun: { singular: "lair location", plural: "lair locations" },
      },
    ]);
  });

  it("keeps lair_location_id when the target campaign can see it", () => {
    const row = { id: "m1", lair_location_id: "loc-visible" };
    const { payload, dropped } = buildCopyPlan("monsters", row, TARGET_CAMPAIGN, USER_ID, LOCATIONS);
    expect(payload.lair_location_id).toBe("loc-visible");
    expect(dropped).toEqual([]);
  });

  it("leaves a null lair_location_id alone", () => {
    const row = { id: "m1", lair_location_id: null };
    const { payload, dropped } = buildCopyPlan("monsters", row, TARGET_CAMPAIGN, USER_ID, LOCATIONS);
    expect(payload.lair_location_id).toBeNull();
    expect(dropped).toEqual([]);
  });
});

/** A species trait row giving these spells (`mechanics.grants.spells`), as the table holds it. */
function trait(...spellIds: string[]): Record<string, unknown> {
  return {
    id: "t1",
    user_id: USER_ID,
    name: "Innate magic",
    mechanics: { grants: { spells: spellIds.map((spell_id) => ({ spell_id })) } },
  };
}
const SPECIES_ROW = { id: "sp1", features: { "1": ["t1"] }, subraces: [{ name: "Fenborn", features: {} }] };
const grantedIds = (rows: Record<string, unknown>[]) =>
  (rows[0]!.mechanics as { grants: { spells: Array<{ spell_id: string }> } }).grants.spells.map((g) => g.spell_id);

describe("copySpeciesTraits: the spells a trait gives", () => {
  it("a library slug always travels and is never looked up", () => {
    // Empty referenced map: were the slug looked up it would read as unreadable and be dropped.
    const { rows, dropped } = copySpeciesTraits(SPECIES_ROW, [trait(LIBRARY_SLUG)], TARGET_CAMPAIGN, USER_ID, new Map());
    expect(grantedIds(rows)).toEqual([LIBRARY_SLUG]);
    expect(dropped).toEqual([]);
  });

  it("removes a grant whose spell the target campaign cannot see, and says so", () => {
    const { rows, dropped } = copySpeciesTraits(
      SPECIES_ROW,
      [trait(SPELL_OTHER_CAMPAIGN, SPELL_VISIBLE)],
      TARGET_CAMPAIGN,
      USER_ID,
      REFERENCED,
    );
    expect(grantedIds(rows)).toEqual([SPELL_VISIBLE]);
    expect(dropped).toEqual([
      {
        label: "Granted spells",
        names: ["Mage Hand"],
        removedEntries: true,
        entryNoun: { singular: "granted spell", plural: "granted spells" },
      },
    ]);
  });

  it("a spell the target campaign can see travels unchanged", () => {
    const { rows, dropped } = copySpeciesTraits(SPECIES_ROW, [trait(SPELL_VISIBLE)], TARGET_CAMPAIGN, USER_ID, REFERENCED);
    expect(grantedIds(rows)).toEqual([SPELL_VISIBLE]);
    expect(dropped).toEqual([]);
  });

  it("leaves the trait's other mechanics when its last spell goes", () => {
    const source = { ...trait(SPELL_OTHER_CAMPAIGN), mechanics: { passive: [{ kind: "sense" }], grants: { spells: [{ spell_id: SPELL_OTHER_CAMPAIGN }] } } };
    const { rows } = copySpeciesTraits(SPECIES_ROW, [source], TARGET_CAMPAIGN, USER_ID, REFERENCED);
    expect(rows[0]!.mechanics).toEqual({ passive: [{ kind: "sense" }], grants: {} });
  });
});

describe("buildCopyPlan — puzzle_rooms", () => {
  const LOOKUPS = refMap([
    { id: "loc-1", name: "The Sunken Keep", campaignId: TARGET_CAMPAIGN },
    { id: "feat-1", name: "Rune Door", campaignId: OTHER_CAMPAIGN },
  ]);

  it("clears location_id and dungeon_feature_id per the visibility rule", () => {
    const row = { id: "p1", location_id: "loc-1", dungeon_feature_id: "feat-1" };
    const { payload, dropped } = buildCopyPlan("puzzle_rooms", row, TARGET_CAMPAIGN, USER_ID, LOOKUPS);
    expect(payload.location_id).toBe("loc-1"); // visible, kept
    expect(payload.dungeon_feature_id).toBeNull(); // other campaign, dropped
    expect(dropped).toEqual([
      {
        label: "Dungeon feature",
        names: ["Rune Door"],
        removedEntries: false,
        entryNoun: { singular: "dungeon feature", plural: "dungeon features" },
      },
    ]);
  });

  it("keeps library_dungeon_feature_id: library content is valid in every campaign", () => {
    const row = { id: "p1", dungeon_feature_id: "feat-1", library_dungeon_feature_id: "grimoire_rune_door" };
    const { payload, dropped } = buildCopyPlan("puzzle_rooms", row, TARGET_CAMPAIGN, USER_ID, LOOKUPS);
    expect(payload.library_dungeon_feature_id).toBe("grimoire_rune_door");
    expect(payload.dungeon_feature_id).toBeNull();
    expect(dropped.map((d) => d.label)).toEqual(["Dungeon feature"]);
    expect(referencedIds("puzzle_rooms", row)).toEqual({ dungeon_features: ["feat-1"] });
  });

  // Bug caught: a copied puzzle still shown to the source campaign's characters (a named list, or 'party').
  it.each([
    ["members", { audience: "members", audience_members: ["pm-1", "pm-2"] }],
    ["party", { audience: "party", audience_members: [] }],
  ])("always clears a %s audience to nobody, silently — never in the drop report", (_name, audience) => {
    const row = { id: "p1", ...audience };
    const { payload, dropped } = buildCopyPlan("puzzle_rooms", row, TARGET_CAMPAIGN, USER_ID, new Map());
    expect(payload).toMatchObject({ audience: "nobody", audience_members: [] });
    expect(dropped).toEqual([]);
  });
});

describe("buildCopyPlan — loot_tables", () => {
  const LOOKUPS = refMap([
    { id: "mon-1", name: "Owlbear", campaignId: TARGET_CAMPAIGN },
    { id: "item-1", name: "Vial of Acid", campaignId: OTHER_CAMPAIGN },
    { id: "item-2", name: "Potion of Healing", campaignId: TARGET_CAMPAIGN },
  ]);

  it("filters monster_ids per the visibility rule", () => {
    const row = { id: "lt1", monster_ids: ["mon-1"], entries: [] };
    const { payload, dropped } = buildCopyPlan("loot_tables", row, TARGET_CAMPAIGN, USER_ID, LOOKUPS);
    expect(payload.monster_ids).toEqual(["mon-1"]);
    expect(dropped).toEqual([]);
  });

  it("removes a dangling item entry outright, rather than blanking item_id (removedEntries: true)", () => {
    const row = {
      id: "lt1",
      monster_ids: [],
      entries: [
        { id: "e1", type: "item", item_id: "item-1", drop_chance: 50 }, // other campaign
        { id: "e2", type: "item", item_id: "item-2", drop_chance: 100 }, // visible
        { id: "e3", type: "currency", pp: 10, drop_chance: 100 }, // no item_id at all
      ],
    };
    const { payload, dropped } = buildCopyPlan("loot_tables", row, TARGET_CAMPAIGN, USER_ID, LOOKUPS);
    const entries = payload.entries as Array<{ id: string }>;
    expect(entries.map((e) => e.id)).toEqual(["e2", "e3"]);
    expect(dropped).toEqual([
      {
        label: "Loot entries",
        names: ["Vial of Acid"],
        removedEntries: true,
        entryNoun: { singular: "loot entry", plural: "loot entries" },
      },
    ]);
  });

  it("an entry with type absent defaults to 'item' (matches validateEntries' own default)", () => {
    const row = { id: "lt1", monster_ids: [], entries: [{ id: "e1", item_id: "item-1", drop_chance: 50 }] };
    const { payload, dropped } = buildCopyPlan("loot_tables", row, TARGET_CAMPAIGN, USER_ID, LOOKUPS);
    expect(payload.entries).toEqual([]);
    expect(dropped).toEqual([
      {
        label: "Loot entries",
        names: ["Vial of Acid"],
        removedEntries: true,
        entryNoun: { singular: "loot entry", plural: "loot entries" },
      },
    ]);
  });
});

// Fails if a copy carries the source table's sharing to another table's players.
describe("buildCopyPlan — roll_tables sharing (#1449)", () => {
  it("starts unshared", () => {
    const { payload } = buildCopyPlan("roll_tables", { id: "rt1", entries: [], players_can_roll: true }, TARGET_CAMPAIGN, USER_ID, refMap([]));
    expect(payload.players_can_roll).toBe(false);
  });
});

describe("buildCopyPlan — roll_tables", () => {
  const LOOKUPS = refMap([{ id: "enc-1", name: "Ambush!", campaignId: OTHER_CAMPAIGN }]);

  it("clears encounter_id but keeps the entry — its label reads on its own", () => {
    const row = {
      id: "rt1",
      entries: [{ id: "e1", min: 1, max: 4, label: "Wolves howl in the distance", encounter_id: "enc-1" }],
    };
    const { payload, dropped } = buildCopyPlan("roll_tables", row, TARGET_CAMPAIGN, USER_ID, LOOKUPS);
    const entries = payload.entries as Array<{ label: string; encounter_id: string | null }>;
    expect(entries).toHaveLength(1);
    expect(entries[0].encounter_id).toBeNull();
    expect(entries[0].label).toBe("Wolves howl in the distance");
    expect(dropped).toEqual([
      {
        label: "Linked encounters",
        names: ["Ambush!"],
        removedEntries: false,
        entryNoun: { singular: "linked encounter", plural: "linked encounters" },
      },
    ]);
  });

  it("an entry with no encounter passes through untouched", () => {
    const row = { id: "rt1", entries: [{ id: "e1", min: 1, max: 4, label: "Nothing happens" }] };
    const { payload, dropped } = buildCopyPlan("roll_tables", row, TARGET_CAMPAIGN, USER_ID, LOOKUPS);
    expect(payload.entries).toEqual(row.entries);
    expect(dropped).toEqual([]);
  });
});

describe("buildCopyPlan — spells and traps have no cross-entity references", () => {
  it.each(["spells", "traps"] as BulkScopeTable[])("%s never produces a drop report", (table) => {
    const row = { id: "x1", name: "Whatever", tags: ["a", "b"] };
    const { dropped } = buildCopyPlan(table, row, TARGET_CAMPAIGN, USER_ID, new Map());
    expect(dropped).toEqual([]);
  });
});

describe("referencedIds", () => {
  it("items: the spells in its rules", () => {
    const spells = [SPELL_VISIBLE, SPELL_GENERAL].map((spell_id) => ({ spell_id, cost: 1 }));
    expect(referencedIds("items", { mechanics: { spells } })).toEqual({ spells: [SPELL_VISIBLE, SPELL_GENERAL] });
    expect(referencedIds("items", { mechanics: {} })).toEqual({});
  });

  it("monsters: lair_location_id", () => {
    expect(referencedIds("monsters", { lair_location_id: "loc-1" })).toEqual({ locations: ["loc-1"] });
    expect(referencedIds("monsters", { lair_location_id: null })).toEqual({});
  });

  it("species: its spells are on its trait rows, so the row itself points at none", () => {
    expect(referencedIds("species", { features: { "1": ["t1"] } })).toEqual({});
  });

  it("puzzle_rooms: location_id + dungeon_feature_id, never the audience", () => {
    expect(
      referencedIds("puzzle_rooms", {
        location_id: "loc-1",
        dungeon_feature_id: "feat-1",
        audience: "members",
        audience_members: ["pm-1", "pm-2"],
      }),
    ).toEqual({ locations: ["loc-1"], dungeon_features: ["feat-1"] });
    expect(referencedIds("puzzle_rooms", { location_id: null, dungeon_feature_id: null })).toEqual({});
  });

  it("loot_tables: monster_ids + item entries only", () => {
    const row = {
      monster_ids: ["mon-1"],
      entries: [
        { type: "item", item_id: "item-1" },
        { type: "currency", pp: 5 }, // no item_id contributed
        { item_id: "item-2" }, // type absent -> defaults to "item"
      ],
    };
    expect(referencedIds("loot_tables", row)).toEqual({ monsters: ["mon-1"], items: ["item-1", "item-2"] });
  });

  // Bug caught: an entry held on a base looked up as "entry@base", a row that does not exist, so the copy reported it as unreadable and dropped it.
  it("loot_tables: an entry on a base is looked up by its entry (#1359)", () => {
    expect(referencedIds("loot_tables", { monster_ids: [], entries: [{ type: "item", item_id: "item-1@srd_longsword" }] })).toEqual({ items: ["item-1"] });
  });

  it("roll_tables: entries' encounter_id only", () => {
    const row = { entries: [{ encounter_id: "enc-1" }, { label: "nothing" }] };
    expect(referencedIds("roll_tables", row)).toEqual({ encounters: ["enc-1"] });
  });

  it("spells and traps: always empty", () => {
    expect(referencedIds("spells", { name: "Fireball" })).toEqual({});
    expect(referencedIds("traps", { name: "Pit trap" })).toEqual({});
  });
});

// A library row belongs to no campaign, so it can never dangle — but a campaign
// only *sees* a source it has enabled, so a copy can carry a grant the target
// cannot resolve. That is reported, never dropped: the fix is one toggle in the
// target campaign, and silently losing the grant would be the worse outcome.
describe("traitReferencedIds and libraryReferencedIds", () => {
  it("name a species' library-slug grants and its uuid ones apart, once each", () => {
    const rows = [trait(LIBRARY_SLUG, SPELL_VISIBLE), trait(SPELL_VISIBLE)];
    expect(libraryReferencedIds(rows)).toEqual({ library_spells: [LIBRARY_SLUG] });
    expect(traitReferencedIds(rows)).toEqual({ spells: [SPELL_VISIBLE] });
  });

  it("find nothing for a trait that gives no spell", () => {
    expect(libraryReferencedIds([{ id: "t", mechanics: {} }])).toEqual({});
    expect(traitReferencedIds([{ id: "t", mechanics: null }])).toEqual({});
  });
});

describe("referencedIds — npcs and factions", () => {
  it("npcs: location_id, linked_monster_id, scriptorium_doc_id", () => {
    expect(
      referencedIds("npcs", {
        location_id: "loc-1",
        linked_monster_id: "mon-1",
        scriptorium_doc_id: "doc-1",
      }),
    ).toEqual({ locations: ["loc-1"], monsters: ["mon-1"], scriptorium_documents: ["doc-1"] });
    expect(referencedIds("npcs", { location_id: null, linked_monster_id: null, scriptorium_doc_id: null })).toEqual(
      {},
    );
  });

  it("factions: only a House's seat, when it has one", () => {
    expect(referencedIds("factions", { name: "The Iron Circle" })).toEqual({});
    expect(referencedIds("factions", { name: "House Thane", seat_location_id: "loc-1" })).toEqual({ locations: ["loc-1"] });
  });
});

describe("buildCopyPlan — npcs and factions (single row, no batch)", () => {
  const LOOKUPS = refMap([
    { id: "loc-1", name: "The Sunken Keep", campaignId: TARGET_CAMPAIGN },
    { id: "mon-1", name: "Owlbear", campaignId: OTHER_CAMPAIGN },
  ]);

  it("clears location_id/linked_monster_id/scriptorium_doc_id per the visibility rule", () => {
    const row = { id: "n1", location_id: "loc-1", linked_monster_id: "mon-1", scriptorium_doc_id: "doc-missing" };
    const { payload, dropped } = buildCopyPlan("npcs", row, TARGET_CAMPAIGN, USER_ID, LOOKUPS);
    expect(payload.location_id).toBe("loc-1"); // visible, kept
    expect(payload.linked_monster_id).toBeNull(); // other campaign, dropped
    expect(payload.scriptorium_doc_id).toBeNull(); // unreadable, dropped
    expect(dropped).toEqual([
      {
        label: "Linked monster",
        names: ["Owlbear"],
        removedEntries: false,
        entryNoun: { singular: "linked monster", plural: "linked monsters" },
      },
      {
        label: "Linked document",
        names: ["a row you no longer have access to"],
        removedEntries: false,
        entryNoun: { singular: "linked document", plural: "linked documents" },
      },
    ]);
  });

  it("factions carry nothing else to filter — the row passes through untouched", () => {
    const row = { id: "f1", name: "The Iron Circle", faction_type: "Guild", audience: "nobody", audience_members: [] };
    const { payload, dropped } = buildCopyPlan("factions", row, TARGET_CAMPAIGN, USER_ID, new Map());
    expect(payload.name).toBe("The Iron Circle");
    expect(dropped).toEqual([]);
  });

  // #885 defect 1: the audience (and, for npcs, is_revealed) name the
  // SOURCE campaign's party members / reveal state — nothing a DM in the
  // target campaign was ever asked about. Categorical, like puzzle_rooms
  // above: cleared silently, never reported in `dropped`.
  it("an npc copy arrives unrevealed to nobody, with player_visible_fields intact", () => {
    const row = {
      id: "n1",
      audience: "party",
      audience_members: [],
      is_revealed: true,
      player_visible_fields: ["portrait", "name"],
    };
    const { payload, dropped } = buildCopyPlan("npcs", row, TARGET_CAMPAIGN, USER_ID, new Map());
    expect(payload).toMatchObject({ audience: "nobody", audience_members: [] });
    expect(payload.is_revealed).toBe(false);
    // The DM's authored choice of *which* fields a reveal would show is not
    // an audience — it travels with the copy untouched.
    expect(payload.player_visible_fields).toEqual(["portrait", "name"]);
    expect(dropped).toEqual([]);
  });

  it("a House keeps a seat the target campaign can see and drops one it cannot", () => {
    const kept = buildCopyPlan("factions", { id: "f1", seat_location_id: "loc-1" }, TARGET_CAMPAIGN, USER_ID, LOOKUPS);
    expect(kept.payload.seat_location_id).toBe("loc-1");
    expect(kept.dropped).toEqual([]);
    const far = refMap([{ id: "loc-far", name: "Far tower", campaignId: OTHER_CAMPAIGN }]);
    const lost = buildCopyPlan("factions", { id: "f1", seat_location_id: "loc-far" }, TARGET_CAMPAIGN, USER_ID, far);
    expect(lost.payload.seat_location_id).toBeNull();
    expect(lost.dropped).toEqual([
      { label: "Seat", names: ["Far tower"], removedEntries: false, entryNoun: { singular: "seat", plural: "seats" } },
    ]);
  });

  it("a faction copy arrives visible to nobody", () => {
    const row = { id: "f1", name: "The Iron Circle", audience: "members", audience_members: ["pm-1"] };
    const { payload, dropped } = buildCopyPlan("factions", row, TARGET_CAMPAIGN, USER_ID, new Map());
    expect(payload).toMatchObject({ audience: "nobody", audience_members: [] });
    expect(dropped).toEqual([]);
  });
});

// #885: mixing npcs/factions into the tables covered by the pre-existing
// generic switch-exhaustiveness/id-stripping behaviour, without disturbing the
// original eight's own assertions (which still run, unmodified, above).
describe("buildCopyPlan — npcs and factions follow the same universal shape as the original eight", () => {
  it.each(["npcs", "factions"] as BulkScopeTable[])(
    "strips id/created_at/updated_at and re-scopes campaign_id + user_id for %s",
    (table) => {
      const row = {
        id: "src-row",
        user_id: "someone-else",
        created_at: "2020-01-01",
        updated_at: "2020-01-02",
        campaign_id: OTHER_CAMPAIGN,
        name: "Whatever",
      };
      const { payload } = buildCopyPlan(table, row, TARGET_CAMPAIGN, USER_ID, new Map());
      expect(payload.id).toBeUndefined();
      expect(payload.campaign_id).toBe(TARGET_CAMPAIGN);
      expect(payload.user_id).toBe(USER_ID);
    },
  );

  it.each(["npcs", "factions"] as BulkScopeTable[])("has no source-identity columns to strip for %s", (table) => {
    const row = { id: "src-row", name: "Whatever" };
    const { payload } = buildCopyPlan(table, row, TARGET_CAMPAIGN, USER_ID, new Map());
    expect("source_document_key" in payload).toBe(false);
  });
});

// ── joinRowReferencedIds ─────────────────────────────────────────────────────

type LinkEndSpec = [kind: string, id: string];

/** A `world_links` row as `select *` returns it: one end column per side set, the rest null. */
function linkRow(ends: { from: LinkEndSpec; to: LinkEndSpec }, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const columns = (side: "from" | "to", [kind, id]: LinkEndSpec): Record<string, unknown> => {
    const out: Record<string, unknown> = { [`${side}_kind`]: kind };
    for (const k of ["npc", "party_member", "faction", "location", "deity", "item"]) out[`${side}_${k}_id`] = k === kind ? id : null;
    out[`${side}_id`] = id; // generated by Postgres; the plan must not send it back
    return out;
  };
  return {
    id: "link-1",
    user_id: "someone-else",
    campaign_id: OTHER_CAMPAIGN,
    ...columns("from", ends.from),
    ...columns("to", ends.to),
    type: "rival",
    note: "private",
    told: "told",
    audience: "members",
    audience_members: ["pc-1"],
    ai_provenance: null,
    created_at: "2020-01-01",
    updated_at: "2020-01-01",
    ...extra,
  };
}

describe("joinRowReferencedIds", () => {
  it("world_links: each end keyed under its kind's table; a party member end is never looked up", () => {
    expect(
      joinRowReferencedIds("world_links", linkRow({ from: ["npc", "npc-a"], to: ["faction", "fac-1"] })),
    ).toEqual({ npcs: ["npc-a"], factions: ["fac-1"] });
    expect(
      joinRowReferencedIds("world_links", linkRow({ from: ["deity", "deity-1"], to: ["party_member", "pc-1"] })),
    ).toEqual({ deities: ["deity-1"] });
    expect(
      joinRowReferencedIds("world_links", linkRow({ from: ["location", "loc-1"], to: ["item", "item-1"] })),
    ).toEqual({ locations: ["loc-1"], items: ["item-1"] });
  });

  it("npc_inventory: npc_id under npcs, item_id under items, never library_item_id", () => {
    expect(
      joinRowReferencedIds("npc_inventory", { npc_id: "npc-a", item_id: "item-1", library_item_id: LIBRARY_SLUG }),
    ).toEqual({ npcs: ["npc-a"], items: ["item-1"] });
    expect(joinRowReferencedIds("npc_inventory", { npc_id: "npc-a", item_id: null })).toEqual({ npcs: ["npc-a"] });
  });

  it("faction_npcs: faction_id plus the npc", () => {
    expect(joinRowReferencedIds("faction_npcs", { faction_id: "fac-a", npc_id: "npc-a" })).toEqual({
      factions: ["fac-a"],
      npcs: ["npc-a"],
    });
  });
});

// ── buildCopySetPlan ─────────────────────────────────────────────────────────

describe("buildCopySetPlan", () => {
  function npcRow(id: string, name: string): CopySetSourceRow {
    return {
      table: "npcs",
      row: { id, name, campaign_id: OTHER_CAMPAIGN, location_id: null, linked_monster_id: null, scriptorium_doc_id: null },
    };
  }

  function factionRow(id: string, name: string): CopySetSourceRow {
    return { table: "factions", row: { id, name, campaign_id: OTHER_CAMPAIGN, faction_type: "Guild" } };
  }

  it("mints a uuid per entity row, distinct from the source id", () => {
    const { idMap } = buildCopySetPlan([npcRow("npc-a", "Aldric")], [], TARGET_CAMPAIGN, USER_ID, new Map());
    const minted = idMap.get("npc-a");
    expect(minted).toBeDefined();
    expect(minted).not.toBe("npc-a");
    expect(minted).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("a world link between two copied NPCs is rewritten to minted ids and keeps its words", () => {
    const entities = [npcRow("npc-a", "Aldric"), npcRow("npc-b", "Brenna")];
    const joinRows: CopySetJoinRow[] = [
      { table: "world_links", row: linkRow({ from: ["npc", "npc-a"], to: ["npc", "npc-b"] }) },
    ];
    const plan = buildCopySetPlan(entities, joinRows, TARGET_CAMPAIGN, USER_ID, new Map());

    expect(plan.dropped).toEqual([]);
    const links = plan.linkPayloads.world_links;
    expect(links).toHaveLength(1);
    const [link] = links!;
    expect(link.from_npc_id).toBe(plan.idMap.get("npc-a"));
    expect(link.to_npc_id).toBe(plan.idMap.get("npc-b"));
    expect(link.from_kind).toBe("npc");
    expect(link.campaign_id).toBe(TARGET_CAMPAIGN);
    expect(link.type).toBe("rival");
    expect(link.note).toBe("private");
    expect(link.id).toBeUndefined(); // Postgres mints the link's own id
    expect(link.from_id).toBeUndefined(); // generated columns are never sent
    expect(link.to_id).toBeUndefined();
    expect(link.user_id).toBe(USER_ID);
    expect(link).toMatchObject({ audience: "nobody", audience_members: [] }); // names the source campaign's party
  });

  it("kin_links between two copied NPCs are rewritten to minted ids and keep their details", () => {
    const entities = [npcRow("npc-a", "Aldric"), npcRow("npc-b", "Brenna")];
    const joinRows: CopySetJoinRow[] = [
      {
        table: "kin_links",
        row: {
          id: "kin-1",
          user_id: "someone-else",
          campaign_id: OTHER_CAMPAIGN,
          from_npc_id: "npc-a",
          from_party_member_id: null,
          to_npc_id: "npc-b",
          to_party_member_id: null,
          kind: "parent",
          parent_role: "father",
          adoptive: false,
        },
      },
    ];
    const plan = buildCopySetPlan(entities, joinRows, TARGET_CAMPAIGN, USER_ID, new Map());
    expect(plan.dropped).toEqual([]);
    const [kin] = plan.linkPayloads.kin_links!;
    expect(kin.from_npc_id).toBe(plan.idMap.get("npc-a"));
    expect(kin.to_npc_id).toBe(plan.idMap.get("npc-b"));
    expect(kin.campaign_id).toBe(TARGET_CAMPAIGN);
    expect(kin.parent_role).toBe("father");
    expect(kin.id).toBeUndefined();
    expect(kin.user_id).toBe(USER_ID);
  });

  it("a kin link to a player character is left out and named: party members are not copied", () => {
    const entities = [npcRow("npc-a", "Aldric")];
    const joinRows: CopySetJoinRow[] = [
      {
        table: "kin_links",
        row: { id: "kin-1", from_npc_id: "npc-a", from_party_member_id: null, to_npc_id: null, to_party_member_id: "pc-1", kind: "parent" },
      },
    ];
    const plan = buildCopySetPlan(entities, joinRows, TARGET_CAMPAIGN, USER_ID, refMap([{ id: "npc-a", name: "Aldric", campaignId: OTHER_CAMPAIGN }]));
    expect(plan.linkPayloads.kin_links).toBeUndefined();
    expect(plan.dropped).toHaveLength(1);
    expect(plan.dropped[0].label).toBe("Family links");
    expect(plan.dropped[0].removedEntries).toBe(true);
    expect(plan.dropped[0].names).toEqual(["Aldric and a player character"]);
  });

  it("kin_links cannot go to the general scope: the link is campaign-bound", () => {
    const entities = [npcRow("npc-a", "Aldric"), npcRow("npc-b", "Brenna")];
    const joinRows: CopySetJoinRow[] = [
      { table: "kin_links", row: { id: "kin-1", from_npc_id: "npc-a", to_npc_id: "npc-b", kind: "spouse" } },
    ];
    const plan = buildCopySetPlan(entities, joinRows, null, USER_ID, new Map());
    expect(plan.linkPayloads.kin_links).toBeUndefined();
    expect(plan.dropped.map((d) => d.label)).toContain("Family links");
  });

  it("a world link with one end left behind is not copied, even to a campaign that can see it, and is named", () => {
    const entities = [npcRow("npc-a", "Aldric")];
    const referenced = refMap([
      { id: "npc-a", name: "Aldric", campaignId: OTHER_CAMPAIGN },
      { id: "npc-outside", name: "Cedric", campaignId: TARGET_CAMPAIGN },
    ]);
    const joinRows: CopySetJoinRow[] = [
      { table: "world_links", row: linkRow({ from: ["npc", "npc-a"], to: ["npc", "npc-outside"] }) },
    ];
    const plan = buildCopySetPlan(entities, joinRows, TARGET_CAMPAIGN, USER_ID, referenced);
    expect(plan.linkPayloads.world_links).toBeUndefined();
    expect(plan.dropped).toEqual([
      {
        label: "World links",
        names: ["Aldric and Cedric"],
        removedEntries: true,
        entryNoun: { singular: "world link", plural: "world links" },
      },
    ]);
  });

  it("a world link from a copied NPC to a player character is left out and named", () => {
    const entities = [npcRow("npc-a", "Aldric")];
    const referenced = refMap([{ id: "npc-a", name: "Aldric", campaignId: OTHER_CAMPAIGN }]);
    const joinRows: CopySetJoinRow[] = [
      { table: "world_links", row: linkRow({ from: ["npc", "npc-a"], to: ["party_member", "pc-1"] }) },
    ];
    const plan = buildCopySetPlan(entities, joinRows, TARGET_CAMPAIGN, USER_ID, referenced);
    expect(plan.linkPayloads.world_links).toBeUndefined();
    expect(plan.dropped[0].names).toEqual(["Aldric and a player character"]);
  });

  it("a copied faction membership starts unshared: its audience named the source campaign's party", () => {
    const entities = [factionRow("fac-a", "The Iron Circle"), npcRow("npc-a", "Aldric")];
    const joinRows: CopySetJoinRow[] = [
      {
        table: "faction_npcs",
        row: { id: "fn-1", faction_id: "fac-a", npc_id: "npc-a", role: "Member", audience: "party", audience_members: [] },
      },
    ];
    const plan = buildCopySetPlan(entities, joinRows, TARGET_CAMPAIGN, USER_ID, new Map());
    expect(plan.linkPayloads.faction_npcs?.[0]).toMatchObject({ role: "Member", audience: "nobody", audience_members: [] });
  });

  it("a join row with one endpoint unresolvable is dropped and named", () => {
    const entities = [factionRow("fac-a", "The Iron Circle")];
    const joinRows: CopySetJoinRow[] = [
      { table: "faction_npcs", row: { id: "fn-1", faction_id: "fac-a", npc_id: "npc-unreadable", role: "Member" } },
    ];
    const plan = buildCopySetPlan(entities, joinRows, TARGET_CAMPAIGN, USER_ID, new Map());
    expect(plan.linkPayloads.faction_npcs).toBeUndefined();
    expect(plan.dropped).toEqual([
      {
        label: "Faction members",
        names: ["a row you no longer have access to"],
        removedEntries: true,
        entryNoun: { singular: "member", plural: "members" },
      },
    ]);
  });

  it("a membership broken at both ends is one dropped entry naming both ends", () => {
    const referenced = refMap([{ id: "fac-elsewhere", name: "The Iron Circle", campaignId: OTHER_CAMPAIGN }]);
    const joinRows: CopySetJoinRow[] = [
      { table: "faction_npcs", row: { id: "fn-1", faction_id: "fac-elsewhere", npc_id: "npc-unreadable", role: "Member" } },
    ];
    const plan = buildCopySetPlan([], joinRows, TARGET_CAMPAIGN, USER_ID, referenced);
    expect(plan.dropped).toEqual([
      {
        label: "Faction members",
        names: ["The Iron Circle and a row you no longer have access to"],
        removedEntries: true,
        entryNoun: { singular: "member", plural: "members" },
      },
    ]);
  });

  it("npc_inventory re-scopes its campaign_id to the target", () => {
    const entities = [npcRow("npc-a", "Aldric")];
    const joinRows: CopySetJoinRow[] = [
      {
        table: "npc_inventory",
        row: {
          id: "inv-1",
          campaign_id: OTHER_CAMPAIGN,
          user_id: "someone-else",
          npc_id: "npc-a",
          item_id: null,
          name: "Rusty Dagger",
          quantity: 1,
          notes: null,
          updated_at: "2020-01-01",
          library_item_id: null,
        },
      },
    ];
    const plan = buildCopySetPlan(entities, joinRows, TARGET_CAMPAIGN, USER_ID, new Map());
    const inv = plan.linkPayloads.npc_inventory;
    expect(inv).toHaveLength(1);
    expect(inv![0].campaign_id).toBe(TARGET_CAMPAIGN);
    expect(inv![0].user_id).toBe(USER_ID);
    expect(inv![0].npc_id).toBe(plan.idMap.get("npc-a"));
    expect(inv![0].name).toBe("Rusty Dagger"); // free-text loot survives untouched
  });

  // Bug caught: a library entry's base dropped (or remapped) when an NPC's inventory is copied, so a Flame Tongue greatsword
  // arrives as an entry with no base, which the database refuses and loses the whole copy.
  it("npc_inventory carries a library entry and its base to the target unchanged (#1359)", () => {
    const entities = [npcRow("npc-a", "Aldric")];
    const joinRows: CopySetJoinRow[] = [
      { table: "npc_inventory", row: { id: "inv-1", campaign_id: OTHER_CAMPAIGN, npc_id: "npc-a", item_id: null, library_item_id: "srd_flame_tongue", base_library_item_id: "srd_greatsword", name: "Flame Tongue", quantity: 1 } },
    ];
    const plan = buildCopySetPlan(entities, joinRows, TARGET_CAMPAIGN, USER_ID, new Map());
    expect(plan.linkPayloads.npc_inventory![0]).toMatchObject({ library_item_id: "srd_flame_tongue", base_library_item_id: "srd_greatsword" });
  });

  // Bug caught: an unreadable own entry cleared while its base stays, a base with no entry for the row to hang it on.
  it("npc_inventory clears the base together with a dangling entry (#1359)", () => {
    const entities = [npcRow("npc-a", "Aldric")];
    const joinRows: CopySetJoinRow[] = [
      { table: "npc_inventory", row: { id: "inv-1", campaign_id: OTHER_CAMPAIGN, npc_id: "npc-a", item_id: "item-unreadable", library_item_id: null, base_library_item_id: "srd_longsword", name: "Blade", quantity: 1 } },
    ];
    const plan = buildCopySetPlan(entities, joinRows, TARGET_CAMPAIGN, USER_ID, new Map());
    expect(plan.linkPayloads.npc_inventory![0]).toMatchObject({ item_id: null, base_library_item_id: null });
  });

  it("npc_inventory clears a dangling item_id but keeps the entry (unlike a hard endpoint)", () => {
    const entities = [npcRow("npc-a", "Aldric")];
    const joinRows: CopySetJoinRow[] = [
      {
        table: "npc_inventory",
        row: {
          id: "inv-1",
          campaign_id: OTHER_CAMPAIGN,
          npc_id: "npc-a",
          item_id: "item-unreadable",
          name: "Vial of Acid",
          quantity: 1,
          library_item_id: null,
        },
      },
    ];
    const plan = buildCopySetPlan(entities, joinRows, TARGET_CAMPAIGN, USER_ID, new Map());
    const inv = plan.linkPayloads.npc_inventory;
    expect(inv).toHaveLength(1); // survives
    expect(inv![0].item_id).toBeNull();
    expect(inv![0].name).toBe("Vial of Acid");
    expect(plan.dropped).toEqual([
      {
        label: "Linked item",
        names: ["a row you no longer have access to"],
        removedEntries: false,
        entryNoun: { singular: "linked item", plural: "linked items" },
      },
    ]);
  });

  // #885 defect 2: npc_inventory.campaign_id and world_links.campaign_id
  // are NOT NULL in production, so a general-scope target ("All campaigns",
  // targetCampaignId null) has nowhere for that column to point. Planning the
  // insert anyway would fail at the database after the entity rows in the
  // same batch already committed — JOIN_TABLES_REQUIRING_CAMPAIGN exists so
  // the planner catches this itself and drops the row, named, instead.
  it("npc_inventory is dropped and named when the target is general — its campaign_id is NOT NULL", () => {
    const entities = [npcRow("npc-a", "Aldric")];
    const joinRows: CopySetJoinRow[] = [
      {
        table: "npc_inventory",
        row: {
          id: "inv-1",
          campaign_id: OTHER_CAMPAIGN,
          npc_id: "npc-a",
          item_id: null,
          name: "Rusty Dagger",
          quantity: 1,
          library_item_id: null,
        },
      },
    ];
    const plan = buildCopySetPlan(entities, joinRows, null, USER_ID, new Map());
    expect(plan.linkPayloads.npc_inventory).toBeUndefined();
    expect(plan.dropped).toEqual([
      {
        label: "NPC inventory",
        reason: "needs-campaign",
        names: ["Rusty Dagger"],
        removedEntries: true,
        entryNoun: { singular: "inventory item", plural: "inventory items" },
      },
    ]);
  });

  it("npc_inventory survives when the target is a real campaign", () => {
    const entities = [npcRow("npc-a", "Aldric")];
    const joinRows: CopySetJoinRow[] = [
      {
        table: "npc_inventory",
        row: {
          id: "inv-1",
          campaign_id: OTHER_CAMPAIGN,
          npc_id: "npc-a",
          item_id: null,
          name: "Rusty Dagger",
          quantity: 1,
          library_item_id: null,
        },
      },
    ];
    const plan = buildCopySetPlan(entities, joinRows, TARGET_CAMPAIGN, USER_ID, new Map());
    const inv = plan.linkPayloads.npc_inventory;
    expect(inv).toHaveLength(1);
    expect(inv![0].campaign_id).toBe(TARGET_CAMPAIGN);
    expect(plan.dropped).toEqual([]);
  });

  it("world_links is dropped and named when the target is general: its campaign_id is NOT NULL", () => {
    const entities = [npcRow("npc-a", "Aldric"), npcRow("npc-b", "Brenna")];
    const referenced = refMap([
      { id: "npc-a", name: "Aldric", campaignId: OTHER_CAMPAIGN },
      { id: "npc-b", name: "Brenna", campaignId: OTHER_CAMPAIGN },
    ]);
    const joinRows: CopySetJoinRow[] = [
      { table: "world_links", row: linkRow({ from: ["npc", "npc-a"], to: ["npc", "npc-b"] }) },
    ];
    const plan = buildCopySetPlan(entities, joinRows, null, USER_ID, referenced);
    expect(plan.linkPayloads.world_links).toBeUndefined();
    expect(plan.dropped).toEqual([
      {
        label: "World links",
        reason: "needs-campaign",
        names: ["Aldric and Brenna"],
        removedEntries: true,
        entryNoun: { singular: "world link", plural: "world links" },
      },
    ]);
  });

  it("between factions, only the link with both ends in the batch travels", () => {
    const entities = [factionRow("fac-a", "The Iron Circle"), factionRow("fac-b", "The Crimson Hand")];
    const referenced = refMap([
      { id: "fac-a", name: "The Iron Circle", campaignId: OTHER_CAMPAIGN },
      { id: "deity-1", name: "Bahamut", campaignId: OTHER_CAMPAIGN },
    ]);
    const joinRows: CopySetJoinRow[] = [
      { table: "world_links", row: linkRow({ from: ["faction", "fac-a"], to: ["faction", "fac-b"] }, { id: "l1" }) },
      { table: "world_links", row: linkRow({ from: ["faction", "fac-a"], to: ["deity", "deity-1"] }, { id: "l2" }) },
    ];
    const plan = buildCopySetPlan(entities, joinRows, TARGET_CAMPAIGN, USER_ID, referenced);
    const links = plan.linkPayloads.world_links;
    expect(links).toHaveLength(1);
    expect(links![0].from_faction_id).toBe(plan.idMap.get("fac-a"));
    expect(links![0].to_faction_id).toBe(plan.idMap.get("fac-b"));
    expect(plan.dropped.map((d) => d.names)).toEqual([["The Iron Circle and Bahamut"]]);
  });

  // #885 defect 3: a join row broken on both ends used to push one `dropped`
  // entry per failed column, so `removedEntriesMessage` counted 2 for a
  // single lost row. It must count 1.
  it("a world link broken at both ends yields ONE dropped entry naming both", () => {
    const entities = [npcRow("npc-a", "Aldric")];
    const referenced = refMap([{ id: "npc-other-campaign", name: "Cedric", campaignId: OTHER_CAMPAIGN }]);
    const joinRows: CopySetJoinRow[] = [
      { table: "world_links", row: linkRow({ from: ["npc", "npc-other-campaign"], to: ["npc", "npc-unreadable"] }) },
    ];
    const plan = buildCopySetPlan(entities, joinRows, TARGET_CAMPAIGN, USER_ID, referenced);
    expect(plan.linkPayloads.world_links).toBeUndefined();
    expect(plan.dropped).toEqual([
      {
        label: "World links",
        names: ["Cedric and a row you no longer have access to"],
        removedEntries: true,
        entryNoun: { singular: "world link", plural: "world links" },
      },
    ]);
  });

  it("play-state tables never appear among the join tables a batch fetches", () => {
    const allTables = Object.values(JOIN_TABLES_FOR_ENTITY)
      .flat()
      .map((e) => e.table);
    for (const playState of ["npc_pc_notes", "player_npc_ratings", "npc_favors", "faction_party_members"]) {
      expect(allTables).not.toContain(playState as unknown as CopyJoinTable);
    }
  });

  it("a batch mixing npcs with one of the original eight still mints every row its own id", () => {
    // buildCopySetPlan mints uniformly across every entity in `entities` —
    // it has no way to know in advance which tables' rows a join row might
    // someday need to address, so an item copied alongside an NPC batch gets
    // a minted id exactly like the NPCs do. Nothing currently points *at* an
    // item from inside a batch, so this is unused today, but it costs nothing
    // and keeps the rule uniform rather than special-cased per table.
    const entities: CopySetSourceRow[] = [
      npcRow("npc-a", "Aldric"),
      { table: "items", row: { id: "item-a", name: "Longsword", mechanics: {} } },
    ];
    const plan = buildCopySetPlan(entities, [], TARGET_CAMPAIGN, USER_ID, new Map());
    const itemPayload = plan.payloads.find((p) => p.table === "items")!.payload;
    expect(itemPayload.id).toBe(plan.idMap.get("item-a"));
    expect(itemPayload.id).not.toBe("item-a");
  });

  it("calling buildCopyPlan directly (no batch, no idMap) still leaves the original eight's id to Postgres", () => {
    const row = { id: "item-a", name: "Longsword", mechanics: {} };
    const { payload } = buildCopyPlan("items", row, TARGET_CAMPAIGN, USER_ID, new Map());
    expect(payload.id).toBeUndefined();
  });
});

// #598 F12: `referencedIds` and `buildCopyPlan` each hold a `switch (table)`
// with no runtime default (they do different jobs, so they are deliberately
// NOT collapsed into one config table — see the module's own comments). A
// table silently falling through to the switch's absence-of-a-case case
// wouldn't throw, so a behavioural test can't distinguish "handled" from
// "fell through and happened to look empty". A structural check on the
// source text can: this asserts every table in `BulkScopeTable` has its own
// explicit `case` in both switches, so a ninth table added to the union
// without a matching case in either function fails here rather than shipping
// with silently-unhandled cross-entity references.
describe("referencedIds and buildCopyPlan switches stay exhaustive over BulkScopeTable", () => {
  const source = readFileSync(join(process.cwd(), "src/lib/campaign/copyToCampaign.ts"), "utf-8");

  function functionBody(fnName: string): string {
    const start = source.indexOf(`export function ${fnName}(`);
    if (start === -1) throw new Error(`${fnName} not found in copyToCampaign.ts — did it get renamed?`);
    const nextExport = source.indexOf("\nexport function ", start + 1);
    return source.slice(start, nextExport === -1 ? source.length : nextExport);
  }

  const referencedIdsBody = functionBody("referencedIds");
  const buildCopyPlanBody = functionBody("buildCopyPlan");
  const tables = Object.keys(BULK_SCOPE_QUERY_KEY) as BulkScopeTable[];

  it.each(tables)("referencedIds has an explicit case for %s, not the fallthrough path", (table) => {
    expect(referencedIdsBody).toContain(`case "${table}"`);
  });

  it.each(tables)("buildCopyPlan has an explicit case for %s, not the fallthrough path", (table) => {
    expect(buildCopyPlanBody).toContain(`case "${table}"`);
  });
});

describe("buildCopyPlan — roll_tables, tables inside entries and entry refs (#1449)", () => {
  const AWAY = "aaaaaaaa-0000-4000-8000-000000000001";
  const HERE = "aaaaaaaa-0000-4000-8000-000000000002";
  const GONE = "aaaaaaaa-0000-4000-8000-000000000003";
  const NPC = "aaaaaaaa-0000-4000-8000-000000000004";
  const lookups = refMap([
    { id: AWAY, name: "Gnoll Moods", campaignId: OTHER_CAMPAIGN },
    { id: HERE, name: "Weather", campaignId: null },
    { id: NPC, name: "Mara", campaignId: OTHER_CAMPAIGN },
  ]);
  const copy = (label: string, over: object = {}) => {
    const plan = buildCopyPlan("roll_tables", { id: "rt1", entries: [{ id: "e1", label, ...over }] }, TARGET_CAMPAIGN, USER_ID, lookups);
    return { entry: (plan.payload.entries as Record<string, unknown>[])[0], dropped: plan.dropped };
  };

  // Bug caught: the copy keeping a token for a table the target cannot see, which rolls as "(missing table)".
  it("writes an unreachable table's name in place of its token and reports it", () => {
    const { entry, dropped } = copy(`A {{table:${AWAY}}} day, {{table:${HERE}}}, {{table:grimoire_forest}}`);
    expect(entry.label).toBe(`A Gnoll Moods day, {{table:${HERE}}}, {{table:grimoire_forest}}`);
    expect(dropped).toEqual([
      { label: "Linked tables", names: ["Gnoll Moods"], removedEntries: false, entryNoun: { singular: "linked table", plural: "linked tables" } },
    ]);
  });

  // Bug caught: a table that no longer reads leaving its token, or the notice's placeholder written into the label.
  it("says (missing table) for one that cannot be read", () => {
    const { entry, dropped } = copy(`Then {{table:${GONE}}}`);
    expect(entry.label).toBe("Then (missing table)");
    expect(dropped[0].names).toEqual(["a row you no longer have access to"]);
  });

  // Bug caught: the copy's entry still pointing at another campaign's NPC, whose picture and gift it would carry.
  it("clears a ref the target cannot see, and keeps a library one", () => {
    expect(copy("Mara", { ref: { kind: "npc", id: NPC } }).entry.ref).toBeNull();
    expect(copy("Rope", { ref: { kind: "item", id: "srd_rope" } }).entry.ref).toEqual({ kind: "item", id: "srd_rope" });
  });

  // Bug caught: the named tables never looked up (so every one reads as unreachable), or a library id sent into an
  // `id in (…)` read of a uuid column, which fails the whole copy.
  it("looks up the account's own tables and refs, never a library id", () => {
    const entries = [
      { label: `{{table:${AWAY}}} {{table:grimoire_forest}}`, ref: { kind: "item", id: `${NPC}@srd_longsword` } },
      { label: "x", ref: { kind: "monster", id: "srd_owlbear" } },
    ];
    expect(referencedIds("roll_tables", { entries })).toEqual({ roll_tables: [AWAY], items: [NPC] });
  });

  // Bug caught: two tables copied together, the first still rolling on the original, or on its name in plain words.
  it("rolls on the copy of a table that travels in the same batch", () => {
    const rows = [
      { id: AWAY, entries: [] },
      { id: HERE, entries: [{ label: `{{table:${AWAY}}}` }] },
    ];
    const ids = rollTableCopyIds(rows);
    const [first, second] = rows.map((row) => buildCopyPlan("roll_tables", row, TARGET_CAMPAIGN, USER_ID, lookups, ids));
    expect(first.payload.id).toBeDefined();
    expect(first.payload.id).not.toBe(AWAY);
    expect((second.payload.entries as { label: string }[])[0].label).toBe(`{{table:${first.payload.id}}}`);
    expect(second.payload.id).toBeUndefined();
  });
});

describe("buildCopyPlan — the name culture a species or faction pins (#1449)", () => {
  const MINE = "eeeeeeee-0000-4000-8000-000000000001";
  const AWAY = "eeeeeeee-0000-4000-8000-000000000002";
  const lookups = refMap([
    { id: MINE, name: "Dockside Names", campaignId: TARGET_CAMPAIGN },
    { id: AWAY, name: "Salt Names", campaignId: OTHER_CAMPAIGN },
  ]);
  const tables = ["species", "factions"] as BulkScopeTable[];

  // Bug caught: a library id (never a row of the account's) sent into an `id in (…)` read of a uuid column, which
  // fails the whole copy; or an uuid pin never looked up, so every pin reads as unreachable.
  it.each(tables)("%s: looks up a uuid pin and never a library id", (table) => {
    expect(referencedIds(table, { name_culture_id: MINE })).toMatchObject({ roll_tables: [MINE] });
    expect(referencedIds(table, { name_culture_id: "grimoire_names_coastal" })).not.toHaveProperty("roll_tables");
    expect(referencedIds(table, { name_culture_id: null })).not.toHaveProperty("roll_tables");
  });

  // Bug caught: the copy clearing a pin it could keep (a library culture is shared), or keeping one it cannot read.
  it.each(tables)("%s: keeps a library or visible pin, clears one the target cannot see and names it", (table) => {
    expect(buildCopyPlan(table, { id: "r1", name_culture_id: "grimoire_names_coastal" }, TARGET_CAMPAIGN, USER_ID, lookups).payload.name_culture_id).toBe("grimoire_names_coastal");
    const kept = buildCopyPlan(table, { id: "r1", name_culture_id: MINE }, TARGET_CAMPAIGN, USER_ID, lookups);
    expect(kept.payload.name_culture_id).toBe(MINE);
    expect(kept.dropped).toEqual([]);
    const lost = buildCopyPlan(table, { id: "r1", name_culture_id: AWAY }, TARGET_CAMPAIGN, USER_ID, lookups);
    expect(lost.payload.name_culture_id).toBeNull();
    expect(lost.dropped).toEqual([
      { label: "Name culture", names: ["Salt Names"], removedEntries: false, entryNoun: { singular: "name culture", plural: "name cultures" } },
    ]);
  });

  // Bug caught: a pin to a table copied in the same batch still naming the original (the other campaign's table).
  it("follows a culture copied in the same batch to its copy", () => {
    const copy = "ffffffff-0000-4000-8000-000000000009";
    const plan = buildCopyPlan("factions", { id: "f1", name_culture_id: AWAY }, TARGET_CAMPAIGN, USER_ID, lookups, new Map([[AWAY, copy]]));
    expect(plan.payload.name_culture_id).toBe(copy);
    expect(plan.dropped).toEqual([]);
  });

  // Bug caught: a copied culture losing its shape: the entries rebuilt without slot and concept, or the marker dropped.
  it("a culture table keeps its patterns and each part's slot and concept", () => {
    const row = { id: "rt1", name_patterns: ["family"], dice: null, entries: [{ id: "e1", label: "gull", slot: "start", concept: "bird", weight: 1 }] };
    const { payload } = buildCopyPlan("roll_tables", row, TARGET_CAMPAIGN, USER_ID, new Map());
    expect(payload.name_patterns).toEqual(["family"]);
    expect(payload.entries).toEqual([{ id: "e1", label: "gull", slot: "start", concept: "bird", weight: 1 }]);
  });
});
