import { beforeEach, describe, expect, it, vi } from "vitest";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});

type Inserted = { table: string; rows: Record<string, unknown>[] };
const inserted: Inserted[] = [];
const rpcCalls = vi.hoisted(() => [] as { name: string; args: Record<string, unknown>; insertedBefore: string[] }[]);
const downloads: { blob: Blob; name: string }[] = [];

// The restore writes through supabase; the fake stores what is inserted and the
// wrapper records each insert in order, so the remap can be read back.
vi.mock("@/lib/supabase", () => ({
  getCurrentUser: () => ({ id: "restorer" }),
  supabase: {
    rpc: (name: string, args: Record<string, unknown>) => {
      rpcCalls.push({ name, args, insertedBefore: inserted.map((i) => i.table) });
      return Promise.resolve({ data: null, error: null });
    },
    from: (table: string) => {
      const query = fake.client.from(table);
      const insert = query.insert.bind(query);
      query.insert = (rows: Record<string, unknown> | Record<string, unknown>[], options?: unknown) => {
        inserted.push({ table, rows: Array.isArray(rows) ? rows : [rows] });
        return insert(rows, options);
      };
      return query;
    },
  },
}));
vi.mock("@/lib/downloadBlob", () => ({ downloadBlob: (blob: Blob, name: string) => void downloads.push({ blob, name }) }));
vi.mock("@/composables/campaign/useCampaigns", () => ({
  disposeHomebrewAndDeleteCampaign: vi.fn(),
}));

import { flushPromises, mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { defineComponent } from "vue";
import {
  assertBackupCarriesCharacterEditions,
  executeImport,
  parseBackupFile,
  useExportCampaign,
  type GrimoireBackup,
} from "./useCampaignBackup";

/** A backup with every collection empty unless a test fills it. */
function backupWith(over: Record<string, unknown>): GrimoireBackup {
  const base: Record<string, unknown> = {
    version: "2",
    file_type: "backup",
    campaign: { id: "old-camp", name: "Old", game_system: "dnd5e-2024" },
    ...over,
  };
  return new Proxy(base, {
    get: (t, k) => (k in t ? t[k as string] : []),
  }) as unknown as GrimoireBackup;
}

const member = { id: "pm-1", name: "Brannor", ruleset: "2024" };
const customPin = {
  id: "cc-1",
  party_member_id: "pm-1",
  class_definition_id: "def-1",
  class_definition_kind: "custom",
  subclass_definition_id: "sub-1",
  subclass_name: "Ash",
};

describe("assertBackupCarriesCharacterEditions definitions", () => {
  it("accepts a custom pin whose class and subclass are carried", () => {
    const backup = backupWith({
      party_members: [member],
      character_classes: [customPin],
      custom_classes: [{ id: "def-1" }],
      custom_subclasses: [{ id: "sub-1" }],
    });
    expect(() => assertBackupCarriesCharacterEditions(backup)).not.toThrow();
  });

  it("refuses a backup lacking the definition arrays", () => {
    const backup = {
      party_members: [member],
      character_classes: [],
    } as unknown as GrimoireBackup;
    expect(() => assertBackupCarriesCharacterEditions(backup)).toThrow(/class definitions/);
  });

  it("refuses a pin to a class the backup does not carry", () => {
    const backup = backupWith({
      party_members: [member],
      character_classes: [{ ...customPin, subclass_definition_id: null }],
      custom_classes: [{ id: "other" }],
      custom_subclasses: [],
    });
    expect(() => assertBackupCarriesCharacterEditions(backup)).toThrow(/incomplete: 1 character class/);
  });

  it("refuses a pin to a subclass the backup does not carry", () => {
    const backup = backupWith({
      party_members: [member],
      character_classes: [customPin],
      custom_classes: [{ id: "def-1" }],
      custom_subclasses: [],
    });
    expect(() => assertBackupCarriesCharacterEditions(backup)).toThrow(/incomplete/);
  });
});

describe("assertBackupCarriesCharacterEditions legacy class column", () => {
  // Fails if the check is dropped: the character is restored classless, because `class` is stripped on insert.
  it("refuses a character that names a class but has no class row", () => {
    const backup = backupWith({
      party_members: [{ ...member, class: "Wizard" }],
      character_classes: [],
      custom_classes: [],
      custom_subclasses: [],
    });
    expect(() => assertBackupCarriesCharacterEditions(backup)).toThrow(/Brannor/);
  });
});

describe("assertBackupCarriesCharacterEditions game system", () => {
  // Fails if the check is dropped: a pre-#934 file names `ruleset` and would be restored into a campaign with no system.
  it("refuses a backup whose campaign names no game system", () => {
    const backup = backupWith({ campaign: { id: "old-camp", name: "Old", ruleset: "2024" } });
    expect(() => assertBackupCarriesCharacterEditions(backup)).toThrow(/game system/);
  });

  it("accepts a Generic campaign", () => {
    const backup = backupWith({ campaign: { id: "old-camp", name: "Old", game_system: "generic" } });
    expect(() => assertBackupCarriesCharacterEditions(backup)).not.toThrow();
  });
});

describe("executeImport restored campaign", () => {
  beforeEach(() => {
    inserted.length = 0;
    fake.reset();
  });

  // Bug: a backup from before a column was dropped (`campaigns.optional_rules`, `party_members.disguise_race`) restored nothing at all.
  it("leaves out what a table no longer has, on the campaign's own row and on every other", async () => {
    const backup = backupWith({
      campaign: { id: "old-camp", name: "Old", game_system: "dnd5e-2024", optional_rules: {} },
      notes: [{ id: "n1", title: "Kept", is_player_visible: true }],
    });
    await executeImport(backup, "Restored");
    expect(inserted.find((i) => i.table === "campaigns")!.rows[0]).not.toHaveProperty("optional_rules");
    const note = inserted.find((i) => i.table === "notes")!.rows[0];
    expect(note).toMatchObject({ title: "Kept" });
    expect(note).not.toHaveProperty("is_player_visible");
  });

  it("is the restorer's own new campaign: renamed, unarchived, with fresh feed token and none of the old secrets", async () => {
    const backup = backupWith({
      campaign: {
        id: "old-camp",
        name: "Old",
        user_id: "original-dm",
        is_archived: true,
        ical_token: "old-token",
        spotify_client_id: "sp-old",
        game_system: "dnd5e-2024",
      },
    });
    const campaign = (await executeImport(backup, "Restored")) as { id: string };
    const row = inserted.find((i) => i.table === "campaigns")!.rows[0];
    expect(row).toMatchObject({
      user_id: "restorer",
      name: "Restored",
      is_archived: false,
      spotify_client_id: null,
      game_system: "dnd5e-2024",
    });
    expect(row.id).not.toBe("old-camp");
    expect(row.id).toBe(campaign.id);
    expect(row.ical_token).not.toBe("old-token");
  });

  it("restores characters under the restorer with no player linked, since players re-link after an import", async () => {
    const backup = backupWith({
      party_members: [{ ...member, user_id: "original-dm", owner_user_id: "a-player", campaign_id: "old-camp" }],
    });
    const campaign = (await executeImport(backup, "Restored")) as { id: string };
    const restored = inserted.find((i) => i.table === "party_members")!.rows[0];
    expect(restored).toMatchObject({ user_id: "restorer", owner_user_id: null, campaign_id: campaign.id });
    expect(restored.id).not.toBe("pm-1");
  });

  // Bug caught: a backup from before #1291 carrying `level`, which the restore would send to a column that no longer
  // exists (refused), or drop, losing a classless character's level.
  it("restores an older backup's level as unspent levels, and never writes `level`", async () => {
    rpcCalls.length = 0;
    const backup = backupWith({ party_members: [{ ...member, level: 7 }], level_grants: undefined });
    await executeImport(backup, "Restored");
    const restored = inserted.find((i) => i.table === "party_members")!.rows[0];
    expect(restored).not.toHaveProperty("level");
    expect(restored).not.toHaveProperty("unspent_levels");
    const call = rpcCalls.find((c) => c.name === "restore_level_grants")!;
    expect((call.args as { p_grants: unknown[] }).p_grants).toHaveLength(7);
  });
});

describe("executeImport what lasts on a character (#911 wave 10)", () => {
  beforeEach(() => {
    inserted.length = 0;
    fake.reset();
    rpcCalls.length = 0;
  });

  // Bug caught: a backup restoring `active_effects` whose `by_member` ids name the old table's characters, which no character of the new campaign has.
  it("restores a character with nothing on it", async () => {
    const lasting = [{ id: "e1", label: "Longstrider", spell_id: "srd_srd_longstrider", by_member: "pm-9", ends: "short_rest", effects: [] }];
    await executeImport(backupWith({ party_members: [{ ...member, active_effects: lasting, rest_called: "short" }] }), "Restored");
    expect(inserted.find((i) => i.table === "party_members")!.rows[0]).not.toHaveProperty("active_effects");
    // Bug caught: a restored hero still asked to take a rest called at the old table.
    expect(inserted.find((i) => i.table === "party_members")!.rows[0]).not.toHaveProperty("rest_called");
  });

  // Bug caught: a backup written before the column existed failing the restore.
  it("restores a backup that has no such column", async () => {
    await executeImport(backupWith({ party_members: [member] }), "Restored");
    expect(inserted.find((i) => i.table === "party_members")!.rows).toHaveLength(1);
  });
});

describe("executeImport custom rules and their tracker values", () => {
  beforeEach(() => {
    inserted.length = 0;
    fake.reset();
    rpcCalls.length = 0;
  });
  const value = (id: string, rule_id: string) => ({ id, party_member_id: "pm-1", campaign_id: "old-camp", rule_id, value: 3 });
  const rowsOf = (table: string) => inserted.filter((i) => i.table === table).flatMap((i) => i.rows);

  // Bug caught: the rules not in the backup, so a value pointed at the old campaign's rule and the whole restore was refused.
  it("restores the rules first and puts each value on its restored rule", async () => {
    await executeImport(backupWith({ party_members: [member], rules: [{ id: "r-1", campaign_id: "old-camp", user_id: "the-dm", title: "Cold" }], party_member_tracker_state: [value("s-1", "r-1")] }), "Restored");
    const [rule] = rowsOf("rules");
    const [state] = rowsOf("party_member_tracker_state");
    expect(rule).toMatchObject({ title: "Cold", user_id: "restorer" });
    expect(rule?.id).not.toBe("r-1");
    expect(state).toMatchObject({ rule_id: rule?.id, value: 3, campaign_id: rule?.campaign_id });
    const order = inserted.map((i) => i.table);
    expect(order.indexOf("rules")).toBeLessThan(order.indexOf("party_member_tracker_state"));
  });

  // Bug caught: a backup from before rules were carried refused, or a value on an account's own general rule lost.
  it("leaves out a value whose rule did not come, and keeps one on a rule in no campaign", async () => {
    fake.seed("rules", [{ id: "r-general", campaign_id: null }, { id: "r-old", campaign_id: "old-camp" }]);
    await executeImport(backupWith({ party_members: [member], rules: undefined, party_member_tracker_state: [value("s-1", "r-old"), value("s-2", "r-general"), value("s-3", "r-gone")] }), "Restored");
    expect(rowsOf("party_member_tracker_state").map((row) => row.rule_id)).toEqual(["r-general"]);
  });
});

describe("executeImport levels as grants (#1298)", () => {
  beforeEach(() => {
    inserted.length = 0;
    fake.reset();
    rpcCalls.length = 0;
  });

  const classRow = { id: "cc-1", party_member_id: "pm-1", class_name: "Fighter", class_definition_id: "sys-fighter", class_definition_kind: "system", levels: 2, is_primary: true };
  const grantCalls = () => rpcCalls.filter((c) => c.name === "restore_level_grants");

  // Bug caught: arrival gives a restored character a start level beside its class rows; without the restore it held a third level to spend.
  it("restores a character's own grants under its new id before its class rows go in", async () => {
    const grants = [
      { party_member_id: "pm-1", source: "dm", taken_back_at: null, level: 1, record: null },
      { party_member_id: "pm-1", source: "dm", taken_back_at: null, level: 2, record: null },
    ];
    await executeImport(backupWith({ party_members: [member], character_classes: [classRow], level_grants: grants }), "Restored");
    const [call] = grantCalls();
    const restored = inserted.find((i) => i.table === "party_members")!.rows[0];
    expect(grantCalls()).toHaveLength(1);
    expect((call!.args as { p_member_id: string }).p_member_id).toBe(restored!.id);
    expect((call!.args as { p_grants: { level: number }[] }).p_grants.map((g) => g.level)).toEqual([1, 2]);
    // Bug caught: class rows inserted on top of the levels arrival gave, which passes level 20 and aborts the restore.
    expect(call!.insertedBefore).toContain("party_members");
    expect(call!.insertedBefore).not.toContain("character_classes");
  });

  it("restores a backup from before grants from its characters' columns and class rows", async () => {
    await executeImport(
      backupWith({ party_members: [{ ...member, unspent_levels: 1, level_choices: { "1": { class_name: "Fighter" } } }], character_classes: [classRow], level_grants: undefined }),
      "Restored",
    );
    const grants = (grantCalls()[0]!.args as { p_grants: { level: number | null; record: unknown }[] }).p_grants;
    expect(grants.map((g) => g.level)).toEqual([1, 2, null]);
    expect(grants[0]!.record).toEqual({ class_name: "Fighter" });
  });
});

describe("executeImport spells a trait gives (#911 wave 10)", () => {
  beforeEach(() => {
    inserted.length = 0;
    fake.reset();
  });
  const spellRow = { party_member_id: "pm-1", source_type: "racial", source_label: "Tiefling", source_class_id: null };
  const restoredSpells = () => inserted.filter((i) => i.table === "character_spells").flatMap((i) => i.rows);

  // Bug caught: the file's `granted_by_feature` sent as it came points at a feature row of the old campaign, which fails the
  // whole restore. What the database already gave is left out by `settleTraitSpells` (its own test).
  it("restores no spell with the old campaign's feature on it", async () => {
    const backup = backupWith({
      party_members: [member],
      character_spells: [
        { ...spellRow, id: "cs-1", spell_id: "srd_thaumaturgy", granted_by_feature: "feat-1" },
        { ...spellRow, id: "cs-2", spell_id: "srd_light", source_type: "other", granted_by_feature: null },
      ],
    });
    await executeImport(backup, "Restored");
    expect(restoredSpells().map((r) => r.spell_id)).toEqual(["srd_thaumaturgy", "srd_light"]);
    for (const row of restoredSpells()) expect(row).not.toHaveProperty("granted_by_feature");
  });
});

describe("executeImport items on bases (#1359)", () => {
  beforeEach(() => {
    inserted.length = 0;
    fake.reset();
  });

  // Bug caught: the restore writing only the columns it knew (item_id, library_item_id), so a restored Flame Tongue lost its
  // base and the database refused the row, failing the whole restore.
  it("restores the base of what a character carries, an NPC holds and a shop stocks", async () => {
    const held = { item_id: null, library_item_id: "srd_flame_tongue", base_library_item_id: "srd_greatsword" };
    const backup = backupWith({
      party_members: [member],
      npcs: [{ id: "npc-1", name: "Mara" }],
      locations: [{ id: "loc-1", campaign_id: "old-camp", name: "Shop" }],
      party_inventory: [{ id: "inv-1", name: "Flame Tongue", quantity: 1, carried_by: "pm-1", container_id: null, ...held }],
      npc_inventory: [{ id: "ni-1", npc_id: "npc-1", name: "Flame Tongue", quantity: 1, ...held }],
      store_items: [{ id: "si-1", location_id: "loc-1", visible: true, sort_order: 0, ...held }],
    });
    await executeImport(backup, "Restored");
    for (const table of ["party_inventory", "npc_inventory", "store_items"]) {
      expect(inserted.find((i) => i.table === table)!.rows[0], table).toMatchObject(held);
    }
  });
});

describe("executeImport backstory openings (#1290)", () => {
  beforeEach(() => {
    inserted.length = 0;
    fake.reset();
  });

  // Bug caught: openings dropped from a restore, or kept under the old character id so the row points at nobody.
  it("restores each opening under the restored character's new id, mentions remapped", async () => {
    const opening = JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "entityMention", attrs: { entityType: "npc", id: "npc-1" } }] }] });
    const backup = backupWith({
      party_members: [member],
      npcs: [{ id: "npc-1", name: "Mira" }],
      party_member_backstories: [{ id: "b-1", party_member_id: "pm-1", opening }],
    });
    await executeImport(backup, "Restored");
    const restoredMember = inserted.find((i) => i.table === "party_members")!.rows[0];
    const restoredNpc = inserted.find((i) => i.table === "npcs")!.rows[0];
    const [row] = inserted.find((i) => i.table === "party_member_backstories")!.rows;
    expect(row.party_member_id).toBe(restoredMember.id);
    expect(row.party_member_id).not.toBe("pm-1");
    expect(JSON.parse(row.opening as string).content[0].content[0].attrs.id).toBe(restoredNpc.id);
  });

  // Bug caught: restoring a backup from before #1290 put every player's backstory opening back into the public
  // About, where the whole table reads it: the leak the split closed.
  it("restores an older backup's player_description as the private opening, and leaves the About empty", async () => {
    // The key is absent from such a file; the fixture's proxy answers [] for a key it lacks, so it is named as undefined.
    const old = backupWith({ party_members: [{ ...member, player_description: "she left the Mere" }], party_member_backstories: undefined });
    await executeImport(old, "Restored");
    const restoredMember = inserted.find((i) => i.table === "party_members")!.rows[0];
    expect(restoredMember.player_description).toBeNull();
    expect(inserted.find((i) => i.table === "party_member_backstories")!.rows).toEqual([
      { party_member_id: restoredMember.id, opening: "she left the Mere" },
    ]);
  });

  // Bug caught: a current backup's public About mistaken for an opening and hidden.
  it("keeps the About public in a backup that carries its openings separately", async () => {
    const backup = backupWith({ party_members: [{ ...member, player_description: "the about" }], party_member_backstories: [] });
    await executeImport(backup, "Restored");
    expect(inserted.find((i) => i.table === "party_members")!.rows[0].player_description).toBe("the about");
    expect(inserted.find((i) => i.table === "party_member_backstories")).toBeUndefined();
  });
});

describe("executeImport class definitions", () => {
  beforeEach(() => {
    inserted.length = 0;
    fake.reset();
  });

  it("restores definitions into the new campaign before the characters, and remaps the pins", async () => {
    const backup = backupWith({
      party_members: [member],
      character_classes: [customPin],
      custom_classes: [{ id: "def-1", campaign_id: null, user_id: "someone", class_name: "Tinkerer", created_at: "x" }],
      custom_subclasses: [{ id: "sub-1", campaign_id: "old-camp", user_id: "someone", subclass_name: "Ash", created_at: "x" }],
    });
    const campaign = await executeImport(backup, "Restored");
    const tables = inserted.map((i) => i.table);
    expect(tables.indexOf("custom_classes")).toBeLessThan(tables.indexOf("character_classes"));
    expect(tables.indexOf("custom_subclasses")).toBeLessThan(tables.indexOf("character_classes"));

    const cls = inserted.find((i) => i.table === "custom_classes")!.rows[0];
    const sub = inserted.find((i) => i.table === "custom_subclasses")!.rows[0];
    expect(cls.id).not.toBe("def-1");
    expect(cls.campaign_id).toBe((campaign as { id: string }).id);
    expect(cls.user_id).toBe("restorer");
    expect(cls).not.toHaveProperty("created_at");
    expect(sub.campaign_id).toBe((campaign as { id: string }).id);

    const pin = inserted.find((i) => i.table === "character_classes")!.rows[0];
    expect(pin.class_definition_id).toBe(cls.id);
    expect(pin.subclass_definition_id).toBe(sub.id);
  });
});

describe("executeImport scriptorium document audience", () => {
  beforeEach(() => {
    inserted.length = 0;
    fake.reset();
  });

  it("remaps audience_members onto the restored party, exactly as notes do", async () => {
    const backup = backupWith({
      party_members: [member],
      notes: [{ id: "note-1", audience: "members", audience_members: ["pm-1", "pm-gone"] }],
      scriptorium_documents: [
        { id: "doc-1", title: "Handout", audience: "members", audience_members: ["pm-1", "pm-gone"], drawn_for: "players" },
      ],
    });
    await executeImport(backup, "Restored");
    const pm = inserted.find((i) => i.table === "party_members")!.rows[0];
    const doc = inserted.find((i) => i.table === "scriptorium_documents")!.rows[0];
    const note = inserted.find((i) => i.table === "notes")!.rows[0];
    expect(pm.id).not.toBe("pm-1");
    expect((doc.audience_members as string[])[0]).toBe(pm.id);
    // An id the backup cannot map is handled the same way as on notes.
    expect(doc.audience_members).toEqual(note.audience_members);
    expect(doc).toMatchObject({ audience: "members", drawn_for: "players" });
  });
});

describe("executeImport scriptorium chapters", () => {
  beforeEach(() => {
    inserted.length = 0;
    fake.reset();
  });

  const mention = (id: string) => ({ type: "paragraph", content: [{ type: "entityMention", attrs: { entityType: "npc", id } }] });
  const bodyWith = (...blocks: unknown[]) => ({ type: "doc", content: blocks });

  it("restores the chapters under the restored book's new id, books before chapters", async () => {
    const backup = backupWith({
      scriptorium_documents: [{ id: "doc-1", title: "Handbook", kind: "book", audience: "nobody", audience_members: [] }],
      scriptorium_chapters: [
        { id: "ch-1", document_id: "doc-1", position: 0, title: "", word_count: 0, content: bodyWith({ type: "paragraph" }) },
        { id: "ch-2", document_id: "doc-1", position: 1, title: "", word_count: 0, content: bodyWith({ type: "paragraph" }) },
      ],
    });
    await executeImport(backup, "Restored");
    const tables = inserted.map((i) => i.table);
    expect(tables.indexOf("scriptorium_documents")).toBeLessThan(tables.indexOf("scriptorium_chapters"));
    const book = inserted.find((i) => i.table === "scriptorium_documents")!.rows[0];
    const chapters = inserted.find((i) => i.table === "scriptorium_chapters")!.rows;
    expect(book.id).not.toBe("doc-1");
    expect(chapters.map((c) => c.document_id)).toEqual([book.id, book.id]);
    expect(chapters.map((c) => c.id)).not.toContain("ch-1");
  });

  it("points a restored chapter's mention at the restored NPC, not the old campaign's", async () => {
    const backup = backupWith({
      npcs: [{ id: "npc-1", name: "Mira" }],
      scriptorium_documents: [{ id: "doc-1", title: "Handout", audience: "nobody", audience_members: [] }],
      scriptorium_chapters: [
        { id: "ch-1", document_id: "doc-1", position: 0, title: "", word_count: 0, content: bodyWith(mention("npc-1")) },
      ],
    });
    await executeImport(backup, "Restored");
    const npc = inserted.find((i) => i.table === "npcs")!.rows[0];
    const chapter = inserted.find((i) => i.table === "scriptorium_chapters")!.rows[0];
    const node = (chapter.content as { content: { content: { attrs: { id: string } }[] }[] }).content[0].content[0];
    expect(node.attrs.id).toBe(npc.id);
    expect(npc.id).not.toBe("npc-1");
  });

  // Bug caught: a restore that rebuilds the NPC row from a column list and drops how they talk.
  it("restores an NPC with its Voice", async () => {
    const backup = backupWith({ npcs: [{ id: "npc-1", name: "Mira", voice: "Soft, ends sentences like questions." }] });
    await executeImport(backup, "Restored");
    expect(inserted.find((i) => i.table === "npcs")!.rows[0].voice).toBe("Soft, ends sentences like questions.");
  });

  it("a page-anchored picture follows its chapter to the new id", async () => {
    const backup = backupWith({
      scriptorium_documents: [
        {
          id: "doc-1", title: "Handbook", audience: "nobody", audience_members: [],
          page_furniture: [{ id: "fx", kind: "watermark", anchor: { type: "page", chapterId: "ch-2", page: 1 }, x: 0, y: 0, width: 30, z: "under", props: {} }],
        },
      ],
      scriptorium_chapters: [
        { id: "ch-1", document_id: "doc-1", position: 0, title: "", word_count: 0, content: bodyWith({ type: "paragraph" }) },
        { id: "ch-2", document_id: "doc-1", position: 1, title: "", word_count: 0, content: bodyWith({ type: "paragraph" }) },
      ],
    });
    await executeImport(backup, "Restored");
    const book = inserted.find((i) => i.table === "scriptorium_documents")!.rows[0];
    const chapters = inserted.find((i) => i.table === "scriptorium_chapters")!.rows;
    const anchor = (book.page_furniture as { anchor: { chapterId: string } }[])[0].anchor;
    expect(anchor.chapterId).toBe(chapters[1].id);
  });

  it("an old backup with document content restores as one chapter each, mentions remapped", async () => {
    const backup = backupWith({
      npcs: [{ id: "npc-1", name: "Mira" }],
      scriptorium_documents: [
        { id: "doc-old", title: "Old", audience: "nobody", audience_members: [], content: JSON.stringify(bodyWith(mention("npc-1"))) },
      ],
    });
    await executeImport(backup, "Restored");
    const npc = inserted.find((i) => i.table === "npcs")!.rows[0];
    const book = inserted.find((i) => i.table === "scriptorium_documents")!.rows[0];
    const chapters = inserted.find((i) => i.table === "scriptorium_chapters")!.rows;
    expect(book).not.toHaveProperty("content");
    expect(chapters).toHaveLength(1);
    expect(chapters[0].document_id).toBe(book.id);
    const node = (chapters[0].content as { content: { content: { attrs: { id: string } }[] }[] }).content[0].content[0];
    expect(node.attrs.id).toBe(npc.id);
  });
});

describe("executeImport session log", () => {
  beforeEach(() => {
    inserted.length = 0;
    fake.reset();
  });

  it("restores the log before the notes and answers that point into it", async () => {
    const backup = backupWith({
      campaign_sessions: [{ id: "s-1", campaign_id: "old-camp", user_id: "x", number: 3, started_at: null, ended_at: null }],
      notes: [{ id: "note-1", category: "session", session_id: "s-1" }],
      session_availability: [{ id: "sa-1", session_id: "s-1", available: true }],
    });
    await executeImport(backup, "Restored");
    const tables = inserted.map((i) => i.table);
    expect(tables.indexOf("campaign_sessions")).toBeLessThan(tables.indexOf("notes"));
    expect(tables.indexOf("campaign_sessions")).toBeLessThan(tables.indexOf("session_availability"));

    const session = inserted.find((i) => i.table === "campaign_sessions")!.rows[0];
    const note = inserted.find((i) => i.table === "notes")!.rows[0];
    const answer = inserted.find((i) => i.table === "session_availability")!.rows[0];
    expect(session.id).not.toBe("s-1");
    expect(note.session_id).toBe(session.id);
    expect(answer.session_id).toBe(session.id);
  });

  // Bug caught (#1437): the restored session left without its recap, or pointing at the old campaign's note id.
  it("points the restored session at the restored copy of its recap", async () => {
    const backup = backupWith({
      campaign_sessions: [{ id: "s-1", campaign_id: "old-camp", user_id: "x", number: 3, started_at: null, ended_at: null, recap_note_id: "note-1" }],
      notes: [{ id: "note-1", session_id: "s-1" }],
    });
    await executeImport(backup, "Restored");
    const note = inserted.find((i) => i.table === "notes")!.rows[0];
    expect(note.id).not.toBe("note-1");
    expect(fake.rows("campaign_sessions")[0].recap_note_id).toBe(note.id);
  });

  it("restores an older file's plans as sessions and never writes session_proposals", async () => {
    // Fails if the restore still inserts into the dropped table, or an old file's future plan never becomes a planned session.
    const future = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    const backup = backupWith({
      session_proposals: [{ id: "sp-1", status: "confirmed", title: "The Heist", proposed_date: future, session_id: null }],
      session_availability: [{ id: "sa-1", session_proposal_id: "sp-1", available: true }],
    });
    await executeImport(backup, "Restored");
    expect(inserted.map((i) => i.table)).not.toContain("session_proposals");
    const planned = inserted.find((i) => i.table === "campaign_sessions")!.rows[0];
    expect(planned).toMatchObject({ title: "The Heist", scheduled_on: future, schedule_status: "confirmed" });
    expect(inserted.find((i) => i.table === "session_availability")!.rows[0].session_id).toBe(planned.id);
  });

  it("remaps a discovered monster's session onto the restored log", async () => {
    const backup = backupWith({
      campaign_sessions: [{ id: "s-1", campaign_id: "old-camp", user_id: "x", number: 3, started_at: null, ended_at: null }],
      discovered_monsters: [{ id: "dm-1", campaign_id: "old-camp", audience: "nobody", audience_members: [], session_id: "s-1" }],
    });
    await executeImport(backup, "Restored");
    const session = inserted.find((i) => i.table === "campaign_sessions")!.rows[0];
    const found = inserted.find((i) => i.table === "discovered_monsters")!.rows[0];
    expect(found.session_id).toBe(session.id);
  });
});

describe("executeImport: a backup from before the audience value (#1292 6a)", () => {
  beforeEach(() => {
    inserted.length = 0;
    fake.reset();
  });

  // Bug caught: an old backup's discovered monsters spread `visible_to` into the insert, a column that no longer
  // exists, so the whole restore failed.
  it("translates an old discovery's visible_to into the audience pair, with its members remapped", async () => {
    const backup = backupWith({
      party_members: [{ id: "pm-1", campaign_id: "old-camp", user_id: "x", name: "Tansy" }],
      discovered_monsters: [
        { id: "dm-party", campaign_id: "old-camp", visible_to: null, session_id: null },
        { id: "dm-none", campaign_id: "old-camp", visible_to: [], session_id: null },
        { id: "dm-tansy", campaign_id: "old-camp", visible_to: ["pm-1"], session_id: null },
      ],
    });
    await executeImport(backup, "Restored");
    const rows = inserted.find((i) => i.table === "discovered_monsters")!.rows;
    const tansy = inserted.find((i) => i.table === "party_members")!.rows[0];
    expect(rows.every((r) => !("visible_to" in r))).toBe(true);
    expect(rows.map((r) => [r.audience, r.audience_members])).toEqual([
      ["party", []],
      ["nobody", []],
      ["members", [tansy.id]],
    ]);
  });
});

describe("executeImport discovered monsters, partly shaped rows", () => {
  beforeEach(() => {
    inserted.length = 0;
    fake.reset();
  });
  // Bug caught: audience 'members' with no members failed the database check and aborted the whole restore.
  it("restores a members row with no members as nobody", async () => {
    const backup = backupWith({
      discovered_monsters: [{ id: "dm-x", campaign_id: "old-camp", audience: "members", audience_members: [], session_id: null }],
    });
    await executeImport(backup, "Restored");
    const rows = inserted.find((i) => i.table === "discovered_monsters")!.rows;
    expect([rows[0].audience, rows[0].audience_members]).toEqual(["nobody", []]);
  });
});

describe("executeImport sounds (#1136)", () => {
  beforeEach(() => {
    inserted.length = 0;
    fake.reset();
  });

  it("restores a sound from a backup that still carries the dropped page_id and sort_order", async () => {
    const backup = backupWith({
      sounds: [{ id: "snd-1", campaign_id: "old-camp", name: "Rain", page_id: "pg-gone", sort_order: 3 }],
    });
    await executeImport(backup, "Restored");
    const restored = inserted.find((i) => i.table === "sounds")!.rows[0];
    expect(restored.name).toBe("Rain");
    expect(restored).not.toHaveProperty("page_id");
    expect(restored).not.toHaveProperty("sort_order");
  });
});

describe("executeImport quest clocks (#1011)", () => {
  beforeEach(() => {
    inserted.length = 0;
    fake.reset();
  });

  const clock = {
    id: "clock-1", campaign_id: "old-camp", quest_id: "q-1", label: "The count", segments: 6,
    filled: 4, sort_order: 0, created_by: "someone", created_at: "x", updated_at: "x",
  };

  it("restores a clock into the new quest with only the columns a client may write", async () => {
    const backup = backupWith({ quests: [{ id: "q-1", campaign_id: "old-camp" }], quest_clocks: [clock] });
    const campaign = await executeImport(backup, "Restored");
    const quest = inserted.find((i) => i.table === "quests")!.rows[0];
    const restored = inserted.find((i) => i.table === "quest_clocks")!.rows[0];
    expect(restored.id).not.toBe("clock-1");
    expect(restored.quest_id).toBe(quest.id);
    expect(restored.campaign_id).toBe((campaign as { id: string }).id);
    expect(Object.keys(restored).sort()).toEqual(["campaign_id", "id", "label", "quest_id", "segments", "sort_order"]);
  });

  it("remaps every clock, place and faction a consequence names, after the clock exists", async () => {
    const backup = backupWith({
      quests: [{ id: "q-1", campaign_id: "old-camp" }],
      quest_clocks: [clock],
      locations: [{ id: "loc-1", campaign_id: "old-camp" }],
      factions: [{ id: "fac-1", campaign_id: "old-camp" }],
      quest_consequences: [
        { id: "qc-1", quest_id: "q-1", on_clock_id: "clock-1", on_location_id: null, action: "shift_faction_standing", target_faction_id: "fac-1", target_clock_id: null, target_location_id: null },
        { id: "qc-2", quest_id: "q-1", on_clock_id: null, on_location_id: "loc-1", action: "tick_clock", target_clock_id: "clock-1", target_faction_id: null, target_location_id: null },
      ],
    });
    await executeImport(backup, "Restored");
    const tables = inserted.map((i) => i.table);
    expect(tables.indexOf("quest_clocks")).toBeLessThan(tables.indexOf("quest_consequences"));
    const newClock = inserted.find((i) => i.table === "quest_clocks")!.rows[0];
    const newFaction = inserted.find((i) => i.table === "factions")!.rows[0];
    const newLocation = inserted.find((i) => i.table === "locations")!.rows[0];
    const [fill, tick] = inserted.find((i) => i.table === "quest_consequences")!.rows;
    expect(fill.on_clock_id).toBe(newClock.id);
    expect(fill.target_faction_id).toBe(newFaction.id);
    expect(tick.target_clock_id).toBe(newClock.id);
    expect(tick.on_location_id).toBe(newLocation.id);
  });
});

describe("executeImport NPC memories (#1019)", () => {
  beforeEach(() => {
    inserted.length = 0;
    fake.reset();
  });

  const memory = {
    id: "mem-1",
    campaign_id: "old-camp",
    npc_id: "npc-1",
    session_id: "s-1",
    kind: "promise",
    body: "Swore to keep the ferry open.",
    party_member_ids: ["pm-1", "pm-gone"],
    audience: "members",
    audience_members: ["pm-1"],
  };

  it("remaps the NPC, session, the people present and the audience onto the restored rows", async () => {
    const backup = backupWith({
      party_members: [member],
      npcs: [{ id: "npc-1", name: "Bram" }],
      campaign_sessions: [{ id: "s-1", campaign_id: "old-camp", user_id: "x", number: 1, started_at: null, ended_at: null }],
      npc_memories: [memory],
    });
    await executeImport(backup, "Restored");
    const tables = inserted.map((i) => i.table);
    for (const parent of ["npcs", "party_members", "campaign_sessions"]) {
      expect(tables.indexOf(parent)).toBeLessThan(tables.indexOf("npc_memories"));
    }
    const pm = inserted.find((i) => i.table === "party_members")!.rows[0];
    const npc = inserted.find((i) => i.table === "npcs")!.rows[0];
    const session = inserted.find((i) => i.table === "campaign_sessions")!.rows[0];
    const row = inserted.find((i) => i.table === "npc_memories")!.rows[0];
    expect(row.id).not.toBe("mem-1");
    expect(row.user_id).toBe("restorer");
    expect(row.npc_id).toBe(npc.id);
    expect(row.session_id).toBe(session.id);
    expect((row.party_member_ids as string[])[0]).toBe(pm.id);
    expect(row).toMatchObject({ audience: "members", audience_members: [pm.id] });
  });

  it("remaps the secret's entity and keeps the block id", async () => {
    const backup = backupWith({
      locations: [{ id: "loc-1", name: "Crypt" }],
      npcs: [{ id: "npc-1", name: "Bram" }],
      npc_memories: [
        { ...memory, secret_entity_type: "location", secret_entity_id: "loc-1", secret_id: "11111111-1111-4111-8111-111111111111" },
      ],
    });
    await executeImport(backup, "Restored");
    const loc = inserted.find((i) => i.table === "locations")!.rows[0];
    const row = inserted.find((i) => i.table === "npc_memories")!.rows[0];
    expect(row.secret_entity_id).toBe(loc.id);
    expect(row.secret_id).toBe("11111111-1111-4111-8111-111111111111");
  });

  it("drops the secret reference when its entity is not part of the backup", async () => {
    const backup = backupWith({
      npcs: [{ id: "npc-1", name: "Bram" }],
      npc_memories: [
        { ...memory, secret_entity_type: "item", secret_entity_id: "item-1", secret_id: "11111111-1111-4111-8111-111111111111" },
      ],
    });
    await executeImport(backup, "Restored");
    const row = inserted.find((i) => i.table === "npc_memories")!.rows[0];
    expect(row.secret_entity_type).toBeNull();
    expect(row.secret_entity_id).toBeNull();
    expect(row.secret_id).toBeNull();
  });

  it("restores a backup that predates the ledger without writing any memories", async () => {
    const base: Record<string, unknown> = { version: "2", file_type: "backup", campaign: { id: "old-camp", name: "Old" } };
    const old = new Proxy(base, {
      get: (t, k) => (k === "npc_memories" ? undefined : k in t ? t[k as string] : []),
    }) as unknown as GrimoireBackup;
    await executeImport(old, "Restored");
    expect(inserted.some((i) => i.table === "npc_memories")).toBe(false);
  });
});

describe("executeImport kin links (#1083)", () => {
  beforeEach(() => {
    inserted.length = 0;
    fake.reset();
  });

  it("remaps both ends of a kin link onto the restored NPCs and party members", async () => {
    const backup = backupWith({
      party_members: [member],
      npcs: [{ id: "npc-1", name: "Bram" }, { id: "npc-2", name: "Wren" }],
      kin_links: [
        { id: "k-1", user_id: "x", campaign_id: "old-camp", from_npc_id: "npc-1", from_party_member_id: null, to_npc_id: "npc-2", to_party_member_id: null, kind: "parent" },
        { id: "k-2", user_id: "x", campaign_id: "old-camp", from_npc_id: "npc-1", from_party_member_id: null, to_npc_id: null, to_party_member_id: "pm-1", kind: "parent" },
      ],
    });
    await executeImport(backup, "Restored");
    const tables = inserted.map((i) => i.table);
    expect(tables.indexOf("npcs")).toBeLessThan(tables.indexOf("kin_links"));
    expect(tables.indexOf("party_members")).toBeLessThan(tables.indexOf("kin_links"));
    const [npc1, npc2] = inserted.find((i) => i.table === "npcs")!.rows;
    const pm = inserted.find((i) => i.table === "party_members")!.rows[0];
    const [a, b] = inserted.find((i) => i.table === "kin_links")!.rows;
    expect(a).toMatchObject({ from_npc_id: npc1.id, to_npc_id: npc2.id, user_id: "restorer" });
    expect(a.id).not.toBe("k-1");
    expect(b).toMatchObject({ from_npc_id: npc1.id, to_party_member_id: pm.id });
  });

  it("restores a backup from before family trees: family and sibling bonds become kin, not refused bonds", async () => {
    const backup = backupWith({
      npcs: [{ id: "npc-1", name: "Bram" }, { id: "npc-2", name: "Wren" }, { id: "npc-3", name: "Ida" }],
      npc_relationships: [
        { id: "r-1", npc_id: "npc-1", related_npc_id: "npc-2", relationship_type: "family", notes: "cousins" },
        { id: "r-2", npc_id: "npc-2", related_npc_id: "npc-3", relationship_type: "sibling", notes: null },
        { id: "r-3", npc_id: "npc-1", related_npc_id: "npc-3", relationship_type: "ally", notes: null },
      ],
    });
    await executeImport(backup, "Restored");
    expect(inserted.some((i) => i.table === "npc_relationships")).toBe(false);
    const links = inserted.find((i) => i.table === "world_links")!.rows;
    expect(links.map((l) => l.type)).toEqual(["ally"]);
    const kin = inserted.find((i) => i.table === "kin_links")!.rows;
    expect(kin.map((k) => [k.kind, k.needs_sorting, k.note])).toEqual([
      ["relative", true, "cousins"],
      ["sibling", false, ""],
    ]);
  });

  it("restores a backup that predates family trees without writing any kin", async () => {
    const base: Record<string, unknown> = { version: "2", file_type: "backup", campaign: { id: "old-camp", name: "Old" } };
    const old = new Proxy(base, {
      get: (t, k) => (k === "kin_links" ? undefined : k in t ? t[k as string] : []),
    }) as unknown as GrimoireBackup;
    await executeImport(old, "Restored");
    expect(inserted.some((i) => i.table === "kin_links")).toBe(false);
  });
});

describe("executeImport upgrades the audience of a backup taken before #1292 6b", () => {
  beforeEach(() => {
    inserted.length = 0;
    fake.reset();
  });
  const rowsOf = (table: string) => inserted.find((i) => i.table === table)!.rows;

  it("reads the latch as the party, a list as those members, an empty list as nobody, and never makes a full list the party", async () => {
    const backup = backupWith({
      party_members: [member, { id: "pm-2", name: "Edda", ruleset: "2024" }],
      npcs: [
        { id: "n-latched", name: "A", player_visible_to: ["pm-1", "pm-2"], shared_with_party: true },
        { id: "n-list", name: "B", player_visible_to: ["pm-1"], shared_with_party: false },
        { id: "n-none", name: "C", player_visible_to: [], shared_with_party: false },
        { id: "n-everyone", name: "D", player_visible_to: ["pm-1", "pm-2"], shared_with_party: false },
      ],
    });
    await executeImport(backup, "Restored");
    const [pm1, pm2] = rowsOf("party_members");
    const [latched, list, none, everyone] = rowsOf("npcs");
    expect(latched).toMatchObject({ audience: "party", audience_members: [] });
    expect(list).toMatchObject({ audience: "members", audience_members: [pm1.id] });
    expect(none).toMatchObject({ audience: "nobody", audience_members: [] });
    expect(everyone).toMatchObject({ audience: "members", audience_members: [pm1.id, pm2.id] });
    for (const row of [latched, list, none, everyone]) {
      expect(row).not.toHaveProperty("player_visible_to");
      expect(row).not.toHaveProperty("shared_with_party");
    }
  });

  it("upgrades places, factions and faction memberships the same way, and keeps a pair a newer backup already holds", async () => {
    const backup = backupWith({
      party_members: [member],
      locations: [{ id: "loc-1", name: "Crypt", player_visible_to: [], shared_with_party: true }],
      factions: [
        { id: "fac-1", name: "Guild", player_visible_to: ["pm-1"], shared_with_party: false },
        { id: "fac-2", name: "Order", audience: "party", audience_members: [] },
      ],
      npcs: [{ id: "npc-1", name: "Bram" }],
      faction_npcs: [{ id: "fn-1", faction_id: "fac-1", npc_id: "npc-1", player_visible_to: ["pm-1"], shared_with_party: false }],
      faction_party_members: [{ id: "fp-1", faction_id: "fac-1", party_member_id: "pm-1", player_visible_to: [], shared_with_party: true }],
    });
    await executeImport(backup, "Restored");
    const pm = rowsOf("party_members")[0];
    expect(rowsOf("locations")[0]).toMatchObject({ audience: "party", audience_members: [] });
    expect(rowsOf("factions")[0]).toMatchObject({ audience: "members", audience_members: [pm.id] });
    expect(rowsOf("factions")[1]).toMatchObject({ audience: "party", audience_members: [] });
    expect(rowsOf("faction_npcs")[0]).toMatchObject({ audience: "members", audience_members: [pm.id] });
    expect(rowsOf("faction_party_members")[0]).toMatchObject({ audience: "party", audience_members: [] });
    expect(rowsOf("faction_npcs")[0]).not.toHaveProperty("player_visible_to");
  });

  it("upgrades the audience of a world link from an old backup", async () => {
    const backup = backupWith({
      party_members: [member],
      npcs: [{ id: "npc-1", name: "Bram" }, { id: "npc-2", name: "Wren" }],
      world_links: [
        {
          id: "l-1", campaign_id: "old-camp", user_id: "x", from_kind: "npc", from_npc_id: "npc-1", to_kind: "npc", to_npc_id: "npc-2",
          type: "ally", note: "", told: "", player_visible_to: [], shared_with_party: true, ai_provenance: null,
        },
      ],
    });
    await executeImport(backup, "Restored");
    expect(rowsOf("world_links")[0]).toMatchObject({ audience: "party", audience_members: [] });
  });
});

describe("executeImport world links (#1084)", () => {
  beforeEach(() => {
    inserted.length = 0;
    fake.reset();
  });

  const npcs = [{ id: "npc-1", name: "Bram" }, { id: "npc-2", name: "Wren" }];
  const link = (id: string, to: [string, string]) => ({
    id,
    campaign_id: "old-camp",
    user_id: "x",
    from_kind: "npc",
    from_npc_id: "npc-1",
    to_kind: to[0],
    [`to_${to[0]}_id`]: to[1],
    type: "ally",
    note: "n",
    told: "",
    audience: "members",
    audience_members: ["pm-1", "pm-gone"],
    ai_provenance: null,
    from_id: "npc-1",
    to_id: to[1],
  });

  it("remaps both ends onto the restored rows and the audience onto the restored party", async () => {
    const backup = backupWith({ party_members: [member], npcs, world_links: [link("l-1", ["npc", "npc-2"]), link("l-2", ["party_member", "pm-1"])] });
    await executeImport(backup, "Restored");
    const tables = inserted.map((i) => i.table);
    expect(tables.indexOf("factions")).toBeLessThan(tables.indexOf("world_links"));
    const [n1, n2] = inserted.find((i) => i.table === "npcs")!.rows;
    const pm = inserted.find((i) => i.table === "party_members")!.rows[0];
    const [a, b] = inserted.find((i) => i.table === "world_links")!.rows;
    expect(a).toMatchObject({ from_npc_id: n1.id, to_npc_id: n2.id, user_id: "restorer", type: "ally" });
    expect(a.id).not.toBe("l-1");
    expect(a).not.toHaveProperty("from_id");
    expect(b).toMatchObject({ to_party_member_id: pm.id, audience: "members", audience_members: [pm.id, "pm-gone"] });
    expect(b).not.toHaveProperty("player_visible_to");
  });

  it("drops a link whose end did not restore", async () => {
    const backup = backupWith({ npcs, world_links: [link("l-1", ["npc", "npc-gone"]), link("l-2", ["npc", "npc-2"])] });
    await executeImport(backup, "Restored");
    const rows = inserted.find((i) => i.table === "world_links")!.rows;
    expect(rows).toHaveLength(1);
  });

  it("turns the old tie tables of an earlier backup into links", async () => {
    const backup = backupWith({
      npcs,
      factions: [{ id: "f-1", name: "Guild" }],
      locations: [{ id: "loc-1", name: "Keep", parent_id: null }],
      npc_relationships: [{ id: "r-1", npc_id: "npc-1", related_npc_id: "npc-2", relationship_type: "rival", notes: "feud" }],
      faction_locations: [{ id: "fl-1", faction_id: "f-1", location_id: "loc-1" }],
    });
    await executeImport(backup, "Restored");
    const rows = inserted.find((i) => i.table === "world_links")!.rows;
    expect(rows.map((r) => r.type).sort()).toEqual(["operates_in", "rival"]);
    expect(inserted.some((i) => i.table === "faction_locations" || i.table === "npc_relationships")).toBe(false);
  });
});

describe("exporting a campaign", () => {
  beforeEach(() => {
    fake.reset();
    downloads.length = 0;
  });

  async function exportBackup(campaignId: string): Promise<GrimoireBackup & { campaign: Record<string, unknown> }> {
    let mutation!: ReturnType<typeof useExportCampaign>;
    mount(
      defineComponent({ setup() { mutation = useExportCampaign(); return () => null; } }),
      { global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] } },
    );
    await mutation.mutateAsync(campaignId);
    await flushPromises();
    return JSON.parse(await downloads[0].blob.text());
  }

  const campaignRow = (id: string, name: string) => ({
    id,
    name,
    user_id: "the-dm",
    spotify_client_id: "sp-secret",
    ical_token: "feed-secret",
  });

  // Bug caught: the backup lost who was given which level and what each spent level gave, and carried the account that handed one out.
  it("carries this campaign's characters' levels as grants, and never who gave them", async () => {
    fake.seed("campaigns", [campaignRow("c1", "The Mere")]);
    fake.seed("party_members", [{ id: "pm1", campaign_id: "c1", name: "Ayla" }, { id: "pm2", campaign_id: "c2", name: "Other" }]);
    fake.seed("level_grants", [
      { id: "g1", party_member_id: "pm1", granted_by: "the-dm", source: "dm", taken_back_at: null, level: null, record: null, created_at: "t" },
      { id: "g2", party_member_id: "pm2", granted_by: null, source: "start", taken_back_at: null, level: null, record: null, created_at: "t" },
    ]);
    const backup = await exportBackup("c1");
    expect(backup.level_grants).toEqual([{ party_member_id: "pm1", source: "dm", taken_back_at: null, level: null, record: null, created_at: "t" }]);
  });

  // Bug caught (#1450): the file had neither what is placed on the Atlas's places nor the roads between them.
  it("carries what is placed on this campaign's places, its roads, and the records placements point at", async () => {
    fake.seed("campaigns", [campaignRow("c1", "The Mere")]);
    fake.seed("locations", [{ id: "l1", campaign_id: "c1" }, { id: "l9", campaign_id: "c2" }]);
    fake.seed("location_placements", [{ id: "p1", location_id: "l1", roll_table_id: "t1" }, { id: "p9", location_id: "l9" }]);
    fake.seed("location_roads", [{ id: "w1", campaign_id: "c1" }, { id: "w9", campaign_id: "c2" }]);
    fake.seed("traps", [{ id: "tr1", campaign_id: "c1" }]);
    fake.seed("dungeon_features", [{ id: "f1", campaign_id: "c1" }]);
    fake.seed("notice_boards", [{ id: "b1", campaign_id: "c1" }]);
    fake.seed("notice_board_pins", [{ id: "n1", campaign_id: "c1", board_id: "b1" }]);
    const backup = await exportBackup("c1");
    const ids = (rows?: Record<string, unknown>[]) => rows?.map((row) => row.id);
    expect(ids(backup.location_placements)).toEqual(["p1"]);
    expect(ids(backup.location_roads)).toEqual(["w1"]);
    expect(ids(backup.traps)).toEqual(["tr1"]);
    expect(ids(backup.dungeon_features)).toEqual(["f1"]);
    expect(ids(backup.notice_boards)).toEqual(["b1"]);
    expect(ids(backup.notice_board_pins)).toEqual(["n1"]);
  });

  it("carries this campaign's custom rules", async () => {
    fake.seed("campaigns", [campaignRow("c1", "The Mere")]);
    fake.seed("rules", [{ id: "r1", campaign_id: "c1", title: "Cold" }, { id: "r2", campaign_id: "c2", title: "Other" }]);
    const backup = await exportBackup("c1");
    expect(backup.rules).toEqual([expect.objectContaining({ id: "r1", title: "Cold" })]);
  });

  it("never carries the campaign's Spotify client, feed token or owner, which the file is shared with other people", async () => {
    fake.seed("campaigns", [campaignRow("c1", "The Mere"), campaignRow("c2", "Other")]);
    const backup = await exportBackup("c1");
    expect(backup.campaign).toEqual({ id: "c1", name: "The Mere" });
    expect(downloads[0].name).toBe("the-mere.grimoire-backup");
  });

  it("carries the campaign's books with their chapters, and no other campaign's chapters", async () => {
    fake.seed("campaigns", [campaignRow("c1", "The Mere")]);
    fake.seed("scriptorium_documents", [
      { id: "doc-1", campaign_id: "c1", title: "Mine" },
      { id: "doc-2", campaign_id: "c2", title: "Theirs" },
    ]);
    fake.seed("scriptorium_chapters", [
      { id: "ch-1", document_id: "doc-1", position: 0 },
      { id: "ch-2", document_id: "doc-2", position: 0 },
    ]);
    const backup = await exportBackup("c1");
    expect(backup.scriptorium_chapters?.map((c) => c.id)).toEqual(["ch-1"]);
  });

  // Bug caught: the private openings left out of the file, so a restore loses every character's Before play.
  it("carries this campaign's characters' backstory openings and no other campaign's", async () => {
    fake.seed("campaigns", [campaignRow("c1", "The Mere")]);
    fake.seed("party_members", [{ id: "pm1", campaign_id: "c1" }, { id: "pm-other", campaign_id: "c2" }]);
    fake.seed("party_member_backstories", [
      { id: "b1", party_member_id: "pm1", opening: "mine" },
      { id: "b-other", party_member_id: "pm-other", opening: "theirs" },
    ]);
    const backup = await exportBackup("c1");
    expect(backup.party_member_backstories?.map((b) => b.id)).toEqual(["b1"]);
  });

  it("names the file after the campaign without stray dashes", async () => {
    fake.seed("campaigns", [campaignRow("c1", "  ~The Mere!  ")]);
    await exportBackup("c1");
    expect(downloads[0].name).toBe("the-mere.grimoire-backup");
  });

  it("holds this campaign's rows and their children only", async () => {
    fake.seed("campaigns", [campaignRow("c1", "The Mere")]);
    fake.seed("npcs", [{ id: "n1", campaign_id: "c1" }, { id: "n-other", campaign_id: "c2" }]);
    fake.seed("party_members", [{ id: "pm1", campaign_id: "c1" }, { id: "pm-other", campaign_id: "c2" }]);
    fake.seed("character_classes", [
      { id: "cc1", party_member_id: "pm1", class_definition_kind: "system", class_definition_id: "sys" },
      { id: "cc-other", party_member_id: "pm-other", class_definition_kind: "system", class_definition_id: "sys" },
    ]);
    const backup = await exportBackup("c1");
    expect(backup.npcs.map((r) => r.id)).toEqual(["n1"]);
    expect(backup.party_members.map((r) => r.id)).toEqual(["pm1"]);
    expect(backup.character_classes.map((r) => r.id)).toEqual(["cc1"]);
    expect(backup._meta.entity_counts).toMatchObject({ npcs: 1, party_members: 1 });
  });

  it("leaves out a consequence rule conditioned on a beat or an edge, which this format has nothing to restore it against", async () => {
    fake.seed("campaigns", [campaignRow("c1", "The Mere")]);
    fake.seed("quests", [{ id: "q1", campaign_id: "c1" }]);
    fake.seed("quest_consequences", [
      { id: "plain", quest_id: "q1", on_beat_id: null, on_edge_id: null },
      { id: "beat", quest_id: "q1", on_beat_id: "b1", on_edge_id: null },
      { id: "edge", quest_id: "q1", on_beat_id: null, on_edge_id: "e1" },
    ]);
    const backup = await exportBackup("c1");
    expect(backup.quest_consequences.map((r) => r.id)).toEqual(["plain"]);
  });

  it("refuses when a character plays a homebrew class the exporter cannot read, rather than writing a pin to nothing", async () => {
    fake.seed("campaigns", [campaignRow("c1", "The Mere")]);
    fake.seed("party_members", [{ id: "pm1", campaign_id: "c1" }]);
    fake.seed("character_classes", [{ id: "cc1", party_member_id: "pm1", class_definition_kind: "custom", class_definition_id: "hidden-def" }]);
    let mutation!: ReturnType<typeof useExportCampaign>;
    mount(
      defineComponent({ setup() { mutation = useExportCampaign(); return () => null; } }),
      { global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] } },
    );
    await expect(mutation.mutateAsync("c1")).rejects.toThrow("cannot be backed up");
    expect(downloads).toEqual([]);
  });

  it("includes the campaign-less class a character is pinned to, beside the campaign's own", async () => {
    fake.seed("campaigns", [campaignRow("c1", "The Mere")]);
    fake.seed("party_members", [{ id: "pm1", campaign_id: "c1" }]);
    fake.seed("character_classes", [
      { id: "cc1", party_member_id: "pm1", class_definition_kind: "custom", class_definition_id: "def-global" },
      { id: "cc2", party_member_id: "pm1", class_definition_kind: "custom", class_definition_id: "def-own" },
    ]);
    fake.seed("custom_classes", [
      { id: "def-own", campaign_id: "c1" },
      { id: "def-global", campaign_id: null },
      { id: "def-unrelated", campaign_id: null },
    ]);
    const backup = await exportBackup("c1");
    // One copy each: the campaign's own class is pinned too, and is not fetched twice.
    expect(backup.custom_classes.map((r) => r.id).sort()).toEqual(["def-global", "def-own"]);
  });

  it("writes format version 3, so a restore knows its coins are maps and not the five columns", async () => {
    fake.seed("campaigns", [campaignRow("c1", "The Mere")]);
    expect((await exportBackup("c1")).version).toBe("3");
  });
});

describe("restoring coins (#934)", () => {
  beforeEach(() => {
    inserted.length = 0;
    fake.reset();
  });

  const rowsOf = (table: string) => inserted.find((i) => i.table === table)!.rows;

  it("translates a version 2 backup's five-coin shapes, which the dropped columns would otherwise reject", async () => {
    const backup = backupWith({
      version: "2",
      party_members: [{ ...member, pp: 0, gp: 25, ep: 0, sp: 3, cp: 0 }],
      loot_tables: [{ id: "lt-1", entries: [{ type: "currency", currency_label: "Purse", drop_chance: 80, gp: 10, sp: 0, cp: 4, notes: "" }] }],
      encounters: [{ id: "en-1", reward_currency_pools: [{ id: "p1", label: "Hoard", pp: 0, gp: 200, ep: 0, sp: 0, cp: 0 }] }],
    });
    await executeImport(backup, "Restored");
    const pm = rowsOf("party_members")[0];
    expect(pm.coins).toEqual({ gp: 25, sp: 3 });
    for (const key of ["pp", "gp", "ep", "sp", "cp"]) expect(pm).not.toHaveProperty(key);
    expect(rowsOf("loot_tables")[0].entries).toEqual([
      { type: "currency", currency_label: "Purse", drop_chance: 80, coins: { gp: 10, cp: 4 }, notes: "" },
    ]);
    expect(rowsOf("encounters")[0].reward_currency_pools).toEqual([{ id: "p1", label: "Hoard", coins: { gp: 200 } }]);
  });

  it("restores a version 3 backup's coin maps exactly as they are, in a currency that is not 5e", async () => {
    const backup = backupWith({
      version: "3",
      party_members: [{ ...member, coins: { dollar: 12, cent: 5 } }],
      loot_tables: [{ id: "lt-1", entries: [{ type: "currency", drop_chance: 100, coins: { dollar: 3 } }] }],
      encounters: [{ id: "en-1", reward_currency_pools: [{ id: "p1", label: "Till", coins: { cent: 40 } }] }],
    });
    await executeImport(backup, "Restored");
    expect(rowsOf("party_members")[0].coins).toEqual({ dollar: 12, cent: 5 });
    expect(rowsOf("loot_tables")[0].entries).toEqual([{ type: "currency", drop_chance: 100, coins: { dollar: 3 } }]);
    expect(rowsOf("encounters")[0].reward_currency_pools).toEqual([{ id: "p1", label: "Till", coins: { cent: 40 } }]);
  });

  it("leaves the campaign's currency unset on a version 2 backup so the database default applies", async () => {
    await executeImport(backupWith({ version: "2" }), "Restored");
    expect(rowsOf("campaigns")[0]).not.toHaveProperty("currency");
  });
});

describe("parseBackupFile versions", () => {
  const file = (version: string) =>
    new File([JSON.stringify({ version, file_type: "backup", campaign: { id: "c", game_system: "dnd5e-2014" }, quest_consequences: [], party_members: [], character_classes: [], custom_classes: [], custom_subclasses: [] })], "b.grimoire-backup");

  it("accepts versions 2 and 3 and refuses an older one with a message naming what it restores", async () => {
    await expect(parseBackupFile(file("2"))).resolves.toMatchObject({ version: "2" });
    await expect(parseBackupFile(file("3"))).resolves.toMatchObject({ version: "3" });
    await expect(parseBackupFile(file("1"))).rejects.toThrow(/versions 2 and 3/);
  });

  // Bug: every backup made before campaigns carried a game system was refused,
  // and its old `ruleset` key would have ridden into an insert on a dropped column.
  it("reads an older backup's edition as its game system", async () => {
    const old = new File([JSON.stringify({ version: "3", file_type: "backup", campaign: { id: "c", ruleset: "2024" }, quest_consequences: [], party_members: [], character_classes: [], custom_classes: [], custom_subclasses: [] })], "b.grimoire-backup");
    const backup = await parseBackupFile(old);
    expect(backup.campaign).toEqual({ id: "c", game_system: "dnd5e-2024" });
  });
});

describe("executeImport upgrades the audience of a backup taken before #1292 6c", () => {
  beforeEach(() => {
    inserted.length = 0;
    fake.reset();
  });
  const rowsOf = (table: string) => inserted.find((i) => i.table === table)!.rows;
  const latched = { player_visible_to: ["pm-1", "pm-2"], shared_with_party: true };
  const listed = { player_visible_to: ["pm-1"], shared_with_party: false };
  const empty = { player_visible_to: [], shared_with_party: false };

  // Bug caught: a latched note, puzzle, recipe or memory restored private, or with the dropped columns still on the insert.
  it("reads the latch as the party, a list as its members and an empty list as nobody, on notes, puzzles, recipes and memories", async () => {
    const backup = backupWith({
      party_members: [member, { id: "pm-2", name: "Edda", ruleset: "2024" }],
      npcs: [{ id: "npc-1", name: "Bram" }],
      notes: [{ id: "n1", ...latched }, { id: "n2", ...listed }, { id: "n3", ...empty }],
      puzzle_rooms: [{ id: "pz1", ...latched }, { id: "pz2", ...listed }],
      crafting_recipes: [{ id: "r1", ...latched }, { id: "r2", ...listed }],
      npc_memories: [{ id: "m1", npc_id: "npc-1", kind: "promise", body: "x", party_member_ids: [], ...latched }, { id: "m2", npc_id: "npc-1", kind: "promise", body: "y", party_member_ids: [], ...listed }],
    });
    await executeImport(backup, "Restored");
    const pm1 = rowsOf("party_members")[0];
    for (const table of ["notes", "puzzle_rooms", "crafting_recipes", "npc_memories"]) {
      const rows = rowsOf(table);
      expect(rows[0], table).toMatchObject({ audience: "party", audience_members: [] });
      expect(rows[1], table).toMatchObject({ audience: "members", audience_members: [pm1.id] });
      for (const row of rows) {
        expect(row, table).not.toHaveProperty("player_visible_to");
        expect(row, table).not.toHaveProperty("shared_with_party");
      }
    }
    expect(rowsOf("notes")[2]).toMatchObject({ audience: "nobody", audience_members: [] });
  });

  // Bug caught: an older book's 'players' text read as the enum (insert error) or dropped (the book draws for the DM).
  it("moves an older book's text audience to drawn_for and reads its sharing from the latch", async () => {
    const backup = backupWith({
      party_members: [member],
      scriptorium_documents: [
        { id: "d1", title: "Old latched", audience: "players", ...latched },
        { id: "d2", title: "Old listed", audience: "dm", ...listed },
      ],
    });
    await executeImport(backup, "Restored");
    const pm = rowsOf("party_members")[0];
    const [d1, d2] = rowsOf("scriptorium_documents");
    expect(d1).toMatchObject({ drawn_for: "players", audience: "party", audience_members: [] });
    expect(d2).toMatchObject({ drawn_for: "dm", audience: "members", audience_members: [pm.id] });
    expect(d1).not.toHaveProperty("player_visible_to");
  });

  // Bug caught: a newer backup's pair read as an older file (its enum thrown away for a latch it does not have).
  it("keeps a book that already carries the pair", async () => {
    const backup = backupWith({
      party_members: [member],
      scriptorium_documents: [{ id: "d1", title: "New", audience: "party", audience_members: [], drawn_for: "dm" }],
    });
    await executeImport(backup, "Restored");
    expect(rowsOf("scriptorium_documents")[0]).toMatchObject({ drawn_for: "dm", audience: "party", audience_members: [] });
  });
});

describe("executeImport roll table entries (#1449)", () => {
  beforeEach(() => {
    inserted.length = 0;
    fake.reset();
  });

  // Bug caught: the restored table's entries still naming the old campaign's tables, fight and NPC.
  it("points an entry's table token, encounter and ref at the restored rows, and leaves what the backup lacks", async () => {
    const backup = backupWith({
      roll_tables: [
        {
          id: "11111111-aaaa",
          name: "Road",
          entries: [
            { id: "e1", label: "See {{table:22222222-bbbb}} or {{table:grimoire_forest}}", encounter_id: "enc-1", ref: { kind: "npc", id: "npc-1" } },
            { id: "e2", label: "Quiet", ref: { kind: "item", id: "srd_rope" } },
          ],
        },
        { id: "22222222-bbbb", name: "Who", entries: [] },
      ],
      encounters: [{ id: "enc-1", name: "Ambush" }],
      npcs: [{ id: "npc-1", name: "Mara" }],
    });
    await executeImport(backup, "Restored");
    const rows = inserted.find((i) => i.table === "roll_tables")!.rows;
    const [first, second] = rows[0].entries as Record<string, unknown>[];
    const newWho = rows[1].id as string;
    expect(newWho).not.toBe("22222222-bbbb");
    expect(first.label).toBe(`See {{table:${newWho}}} or {{table:grimoire_forest}}`);
    expect(first.encounter_id).toBe(inserted.find((i) => i.table === "encounters")!.rows[0].id);
    expect(first.encounter_id).not.toBe("enc-1");
    expect((first.ref as { id: string }).id).toBe(inserted.find((i) => i.table === "npcs")!.rows[0].id);
    expect(second).toEqual({ id: "e2", label: "Quiet", ref: { kind: "item", id: "srd_rope" } });
  });
});

describe("executeImport name cultures (#1449)", () => {
  beforeEach(() => {
    inserted.length = 0;
    fake.reset();
  });

  // Bug caught: a restored place or faction still pinned to the old campaign's roll table (unreadable here, so its names
  // fall back silently), or a library culture lost on the way.
  it("points a pin at the restored table, and keeps a library one", async () => {
    const culture = "aaaaaaaa-0000-4000-8000-000000000001";
    const backup = backupWith({
      locations: [
        { id: "loc-1", campaign_id: "old-camp", name: "Harbour", name_culture_id: culture },
        { id: "loc-2", campaign_id: "old-camp", name: "Hold", name_culture_id: "grimoire_names_highcairn" },
      ],
      factions: [{ id: "fac-1", campaign_id: "old-camp", name: "Guild", name_culture_id: culture }],
      roll_tables: [{ id: culture, campaign_id: "old-camp", name: "Harbour Names", dice: null, name_patterns: ["family"], entries: [] }],
    });
    await executeImport(backup, "Restored");
    const restored = inserted.find((i) => i.table === "roll_tables")!.rows[0];
    expect(restored.id).not.toBe(culture);
    expect(restored.name_patterns).toEqual(["family"]);
    const places = inserted.find((i) => i.table === "locations")!.rows;
    expect(places.find((l) => l.name === "Harbour")!.name_culture_id).toBe(restored.id);
    expect(places.find((l) => l.name === "Hold")!.name_culture_id).toBe("grimoire_names_highcairn");
    expect(inserted.find((i) => i.table === "factions")!.rows[0].name_culture_id).toBe(restored.id);
  });
});

describe("restoring what is placed on the Atlas (#1450)", () => {
  beforeEach(() => {
    inserted.length = 0;
    fake.reset();
  });

  const rows = (table: string) => inserted.filter((i) => i.table === table).flatMap((i) => i.rows);
  const only = (table: string) => {
    const [row, ...more] = rows(table);
    expect(more).toEqual([]);
    return row!;
  };

  const places = [{ id: "harbour", name: "Harbour" }, { id: "keep", name: "Keep" }];

  // Bug caught: the restored campaign had its places and its tables, but nothing on them and no roads.
  it("puts a placed table and a road back on the restored places", async () => {
    await executeImport(
      backupWith({
        campaign: { id: "old-camp", name: "Old", game_system: "dnd5e-2024", current_location_id: "keep" },
        locations: places,
        roll_tables: [{ id: "table-1", name: "Rumours" }],
        location_placements: [{ id: "p1", location_id: "harbour", roll_table_id: "table-1", user_id: "old-dm" }],
        location_roads: [{ id: "w1", campaign_id: "old-camp", from_location_id: "harbour", to_location_id: "keep", roll_table_id: "table-1" }],
      }),
      "Restored",
    );
    const [harbour, keep] = ["Harbour", "Keep"].map((name) => rows("locations").find((l) => l.name === name)!.id);
    const table = only("roll_tables").id;
    const campaign = only("campaigns").id;
    expect(harbour).not.toBe("harbour");
    expect(only("location_placements")).toMatchObject({ location_id: harbour, roll_table_id: table, user_id: "restorer" });
    expect(only("location_placements").id).not.toBe("p1");
    expect(only("location_roads")).toMatchObject({ campaign_id: campaign, from_location_id: harbour, to_location_id: keep, roll_table_id: table });
    expect(only("location_roads").id).not.toBe("w1");
    // The campaign row cannot name the old campaign's place; the party's place is set once the restored one exists.
    expect(only("campaigns").current_location_id).toBeNull();
    expect(fake.rows("campaigns")[0]?.current_location_id).toBe(keep);
  });

  // Bug caught: a placed trap, feature or board still named the old campaign's row, which the database refuses.
  it("moves placements, fights and puzzles onto the restored traps, features and boards", async () => {
    await executeImport(
      backupWith({
        locations: places,
        traps: [{ id: "trap-1", name: "Pit" }],
        dungeon_features: [{ id: "feat-1", name: "Lever" }],
        notice_boards: [{ id: "board-1", name: "Square" }],
        notice_board_pins: [{ id: "pin-1", board_id: "board-1", quest_id: "quest-not-carried" }],
        encounters: [{ id: "enc-1", trap_ids: ["trap-1"] }],
        puzzle_rooms: [{ id: "pz-1", dungeon_feature_id: "feat-1" }],
        location_placements: [
          { id: "p1", location_id: "harbour", trap_id: "trap-1" },
          { id: "p2", location_id: "harbour", dungeon_feature_id: "feat-1" },
          { id: "p3", location_id: "keep", notice_board_id: "board-1" },
          { id: "p4", location_id: "keep", library_trap_id: "grimoire_dart" },
        ],
      }),
      "Restored",
    );
    const trap = only("traps").id;
    const feature = only("dungeon_features").id;
    const board = only("notice_boards").id;
    expect(trap).not.toBe("trap-1");
    expect(rows("location_placements")).toEqual([
      expect.objectContaining({ trap_id: trap }),
      expect.objectContaining({ dungeon_feature_id: feature }),
      expect.objectContaining({ notice_board_id: board }),
      expect.objectContaining({ library_trap_id: "grimoire_dart" }),
    ]);
    expect(only("encounters").trap_ids).toEqual([trap]);
    expect(only("puzzle_rooms").dungeon_feature_id).toBe(feature);
    expect(only("notice_board_pins")).toMatchObject({ board_id: board, quest_id: null });
  });

  // Bug caught: one target the file does not carry and the restorer cannot use (deleted, or another account's)
  // was inserted as it stood, and the refusal undid the whole restore.
  it("keeps a placement on the restorer's own library entry and leaves out one it cannot use", async () => {
    fake.seed("traps", [
      { id: "mine", user_id: "restorer", campaign_id: null },
      { id: "theirs", user_id: "someone-else", campaign_id: null },
      { id: "elsewhere", user_id: "restorer", campaign_id: "another" },
    ]);
    await executeImport(
      backupWith({
        locations: places,
        location_placements: [
          { id: "p1", location_id: "harbour", trap_id: "mine" },
          { id: "p2", location_id: "harbour", trap_id: "theirs" },
          { id: "p3", location_id: "keep", trap_id: "elsewhere" },
          { id: "p4", location_id: "gone", library_trap_id: "grimoire_dart" },
        ],
        location_roads: [
          { id: "w1", from_location_id: "harbour", to_location_id: "keep", roll_table_id: "deleted-table" },
          { id: "w2", from_location_id: "harbour", to_location_id: "gone" },
        ],
      }),
      "Restored",
    );
    expect(only("location_placements")).toMatchObject({ trap_id: "mine" });
    expect(only("location_roads").roll_table_id).toBeNull();
  });
});

describe("executeImport a generated map's recipe (#1456)", () => {
  beforeEach(() => {
    inserted.length = 0;
    fake.reset();
  });

  // Bug caught: a restored recipe's pin pointing at the source campaign's place (or one that is gone).
  it("moves the pins' place links onto the restored places and drops a dangling one", async () => {
    const town = { seed: 1, pins: [{ id: "a", kind: "temple", x: 1, y: 2, locationId: "loc-inn" }, { id: "b", kind: "temple", x: 3, y: 4, locationId: "loc-gone" }] };
    const backup = backupWith({
      locations: [
        { id: "loc-town", name: "Town", parent_id: null, map_recipe: { maker: "town", town } },
        { id: "loc-inn", name: "Inn", parent_id: "loc-town" },
      ],
    });
    await executeImport(backup, "Restored");
    const rows = inserted.find((i) => i.table === "locations")!.rows;
    const inn = rows.find((r) => r.name === "Inn")!;
    const recipe = rows.find((r) => r.name === "Town")!.map_recipe as { town: { pins: Record<string, unknown>[] } };
    expect(recipe.town.pins[0].locationId).toBe(inn.id);
    expect(recipe.town.pins[1]).not.toHaveProperty("locationId");
  });

  // Bug caught: one recipe the column refuses fails the insert of every place in the backup.
  it("drops a recipe the column would refuse and still restores the place", async () => {
    await executeImport(backupWith({ locations: [{ id: "loc-town", name: "Town", parent_id: null, map_recipe: { maker: "town" } }] }), "Restored");
    const [town] = inserted.find((i) => i.table === "locations")!.rows;
    expect(town.name).toBe("Town");
    expect(town.map_recipe ?? null).toBeNull();
  });
});
