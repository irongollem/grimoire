import { beforeEach, describe, expect, it, vi } from "vitest";

// The row transforms below are pure; buildBundle reads through the fake, which
// holds rows and honours the filters.
const { fake, auth } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake(), auth: { user: null as { id: string } | null } };
});
vi.mock("@/lib/supabase", () => ({
  supabase: fake.client,
  getCurrentUser: () => auth.user,
}));

import {
  assertBundleCarriesCharacterEditions,
  buildBundle,
  BUNDLE_FORMAT_VERSION,
  buildIdMap,
  bundleLinkRows,
  bundledLinks,
  executeImport,
  remapCharacterClassForImport,
  remapCharacterSpellForImport,
  remapCustomClassForImport,
  remapCustomSubclassForImport,
  remapPartyMemberForImport,
  remapSpeciesForImport,
  remapSpeciesTraitForImport,
  upgradeBundleSpecies,
  remapSpellForImport,
  stripPartyMemberRow,
  upgradeBundleCoins,
  type GrimoireBundle,
  type ImportRemapCtx,
} from "./useWorldBundle";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Row = Record<string, unknown>;

function emptyBundle(over: Partial<GrimoireBundle> = {}): GrimoireBundle {
  return {
    version: BUNDLE_FORMAT_VERSION,
    game_system: "dnd5e-2014",
    file_type: "world_bundle",
    name: "Test Bundle",
    description: "",
    exported_at: "2026-05-20T00:00:00.000Z",
    _meta: { entity_counts: {}, app_version: "1.0.0" },
    ...over,
  };
}

describe("stripPartyMemberRow", () => {
  it("drops ownership + audit columns, keeps character data", () => {
    const stripped = stripPartyMemberRow({
      id: "pm-1",
      user_id: "user-old",
      campaign_id: "camp-old",
      owner_user_id: "player-old",
      created_at: "2026-01-01",
      updated_at: "2026-01-02",
      name: "Brannor",
      level: 5,
      species_id: "sp-1",
      max_hp: 42,
    });

    // Ownership + audit columns are reassigned fresh on import — dropped here.
    expect(stripped.user_id).toBeUndefined();
    expect(stripped.campaign_id).toBeUndefined();
    expect(stripped.owner_user_id).toBeUndefined();
    expect(stripped.created_at).toBeUndefined();
    expect(stripped.updated_at).toBeUndefined();

    // Character data survives the round-trip.
    expect(stripped.id).toBe("pm-1");
    expect(stripped.name).toBe("Brannor");
    expect(stripped.level).toBe(5);
    expect(stripped.species_id).toBe("sp-1");
    expect(stripped.max_hp).toBe(42);
  });
});

describe("buildIdMap", () => {
  it("assigns a fresh UUID for every character-related row", () => {
    const bundle = emptyBundle({
      party_members: [{ id: "pm-1" }, { id: "pm-2" }],
      character_classes: [{ id: "cc-1" }],
      character_spells: [{ id: "cs-1" }],
      custom_classes: [{ id: "cclass-1" }],
      custom_subclasses: [{ id: "csub-1" }],
      species: [{ id: "sp-1" }],
      spells: [{ id: "spell-1" }],
    });

    const map = buildIdMap(bundle);

    for (const oldId of ["pm-1", "pm-2", "cc-1", "cs-1", "cclass-1", "csub-1", "sp-1", "spell-1"]) {
      const fresh = map.get(oldId);
      expect(fresh).toBeDefined();
      expect(fresh).not.toBe(oldId);
      expect(fresh).toMatch(UUID_RE);
    }
  });
});

describe("remapCustomClassForImport", () => {
  it("assigns fresh id, campaign_id and user_id; preserves class data", () => {
    const idMap = new Map([["cclass-1", "cclass-fresh"]]);
    const ctx: ImportRemapCtx = { idMap, campaignId: "camp-new", userId: "dm-importer" };

    const result = remapCustomClassForImport(
      {
        id: "cclass-1",
        class_name: "School of Memory",
        hit_die: 6,
        features: {},
        source: null,
      },
      ctx,
    );

    expect(result.id).toBe("cclass-fresh");
    expect(result.campaign_id).toBe("camp-new");
    expect(result.user_id).toBe("dm-importer");
    expect(result.class_name).toBe("School of Memory");
    expect(result.hit_die).toBe(6);
    expect(result.source).toBeNull();
  });
});

describe("remapCustomSubclassForImport", () => {
  it("assigns fresh id, campaign_id and user_id; preserves name data (no class_id FK)", () => {
    const idMap = new Map([["csub-1", "csub-fresh"]]);
    const ctx: ImportRemapCtx = { idMap, campaignId: "camp-new", userId: "dm-importer" };

    const result = remapCustomSubclassForImport(
      {
        id: "csub-1",
        class_name: "Wizard",
        subclass_name: "School of Memory",
        features: {},
      },
      ctx,
    );

    expect(result.id).toBe("csub-fresh");
    expect(result.campaign_id).toBe("camp-new");
    expect(result.user_id).toBe("dm-importer");
    // Text names travel as-is — no UUID FK to remap
    expect(result.class_name).toBe("Wizard");
    expect(result.subclass_name).toBe("School of Memory");
  });
});

describe("remapPartyMemberForImport level", () => {
  // `party_members.level`, `unspent_levels` and `level_choices` are gone: an old bundle that still carries them must not insert them
  // (the insert is refused); its levels are restored as grants (`legacyLevelGrants`).
  it("carries none of the level columns an old bundle held", () => {
    const ctx = { idMap: new Map(), campaignId: "c", userId: "u" } as unknown as Parameters<typeof remapPartyMemberForImport>[1];
    const out = remapPartyMemberForImport({ id: "pm-1", name: "Brannor", level: 7, unspent_levels: 3, level_choices: { 1: {} } }, ctx);
    expect(out).not.toHaveProperty("level");
    expect(out).not.toHaveProperty("unspent_levels");
    expect(out).not.toHaveProperty("level_choices");
  });
});

describe("remapPartyMemberForImport class_resources", () => {
  // Bug caught: an old bundle's stored pools were inserted into a column that is gone, which refused the whole character.
  it("moves an old bundle's spent pool uses to resources_used and drops the old column", () => {
    const ctx = { idMap: new Map(), campaignId: "c", userId: "u" } as unknown as Parameters<typeof remapPartyMemberForImport>[1];
    const out = remapPartyMemberForImport({ id: "pm-1", name: "Brannor", class_resources: { rage: { current: 1, max: 3, rest: "long" } } }, ctx);
    expect(out).not.toHaveProperty("class_resources");
    expect(out.resources_used).toEqual({ rage: { used: 2, rest: "long" } });
  });
});

describe("remapPartyMemberForImport ruleset", () => {
  const ctx: ImportRemapCtx = { idMap: new Map([["pm-1", "pm-fresh"]]), campaignId: "camp-new", userId: "dm-importer" };

  it("carries the character's own edition, whatever the destination plays", () => {
    // Dropping it had the database stamp the destination's edition on a
    // character whose classes were still the other's.
    expect(remapPartyMemberForImport({ id: "pm-1", name: "Brannor", ruleset: "2014" }, ctx).ruleset).toBe("2014");
    expect(remapPartyMemberForImport({ id: "pm-1", name: "Brannor", ruleset: "2024" }, ctx).ruleset).toBe("2024");
  });

  it("never sends class or subclass: an old bundle carries them and the columns are gone", () => {
    const out = remapPartyMemberForImport({ id: "pm-1", name: "Brannor", ruleset: "2014", class: "Wizard", subclass: "Evocation" }, ctx);
    expect("class" in out).toBe(false);
    expect("subclass" in out).toBe(false);
  });
});

describe("remapSpeciesForImport", () => {
  it("drops the DM note a bundle from before #983 still carries, since the column is gone", () => {
    const ctx: ImportRemapCtx = { idMap: new Map([["sp-1", "sp-new"]]), campaignId: "camp-new", userId: "dm-importer" };
    const row = remapSpeciesForImport({ id: "sp-1", name: "Kenku", notes: "the exporter's secret", campaign_id: "camp-old", user_id: "dm-old" }, ctx);
    expect(row).toEqual({ id: "sp-new", name: "Kenku", speed: { walk: 30 }, features: {}, campaign_id: "camp-new", user_id: "dm-importer" });
  });

  // Bug caught: an old bundle's species arriving with its traits dropped (or its old columns inserted as they came, which fails
  // the whole import). The upgrade runs at parse; the traits arrive as rows, their effects with them.
  it("brings an old bundle's species in with its traits as rows, and its darkvision and carry as effects", () => {
    const old = emptyBundle({
      species: [{
        id: "sp-old", name: "Owlkin", speed: { walk: 30 }, source: null, ruleset: "2014",
        traits: [
          { name: "Moonlit Eyes", description: "You have Darkvision with a range of 120 feet." },
          { name: "Broad Frame", description: "x", carries_as_larger: true },
          { name: "Feathers", description: "Your Armor Class is 13 plus your Dexterity modifier." },
        ],
        natural_armor_ac: 13,
        subraces: [{ name: "Far", description: "", traits: [{ name: "Keen", description: "Blindsight 10 ft." }] }],
      }],
    });
    const up = upgradeBundleSpecies(old);
    const species = up.species![0]!;
    expect(species).not.toHaveProperty("traits");
    expect(species).not.toHaveProperty("natural_armor_ac");
    const byId = new Map((up.species_traits ?? []).map((t) => [t.id as string, t]));
    const named = (ids: string[]) => ids.map((id) => byId.get(id)!);
    const own = named((species.features as Record<string, string[]>)["1"]!);
    expect(own.map((t) => [t.name, t.kind])).toEqual([["Moonlit Eyes", "species_trait"], ["Broad Frame", "species_trait"], ["Feathers", "species_trait"]]);
    expect(own[0]!.mechanics).toEqual({ passive: [{ kind: "sense", sense: "darkvision", feet: 120 }] });
    expect(own[1]!.mechanics).toEqual({ passive: [{ kind: "size", purpose: "carry", steps: 1 }] });
    expect(own[2]!.mechanics).toEqual({ passive: [{ kind: "ac_base", label: "Natural Armor", base: 13, add: [{ kind: "ability", ability: "dex" }], allows_shield: true }] });
    const sub = (species.subraces as Row[])[0]!;
    expect(sub).not.toHaveProperty("traits");
    expect(named((sub.features as Record<string, string[]>)["1"]!)[0]!.mechanics).toEqual({ passive: [{ kind: "sense", sense: "blindsight", feet: 10 }] });
    // The rows take the importer's own ids through the same id map as the species.
    const idMap = buildIdMap(up);
    expect(own.every((t) => idMap.has(t.id as string))).toBe(true);
  });

  it("gives a natural armour base no trait states a trait of its own, and leaves a current species alone", () => {
    const up = upgradeBundleSpecies(emptyBundle({ species: [{ id: "a", speed: { walk: 30 }, traits: [], natural_armor_ac: 15 }] }));
    expect(up.species_traits).toHaveLength(1);
    expect(up.species_traits![0]).toMatchObject({ name: "Natural Armor", mechanics: { passive: [{ kind: "ac_base", base: 15, add: [], allows_shield: true }] } });
    const current = emptyBundle({ species: [{ id: "b", speed: { walk: 30 }, features: { "1": ["t"] } }] });
    expect(upgradeBundleSpecies(current)).toBe(current);
  });

  // Bug caught: a flagged species of an old file arriving as an ordinary one (its disguise gone) or the dropped column inserted
  // as it came, which fails the whole import; and a species that already lists the trait getting a second one.
  it("turns an old file's is_shapeshifter into a trait that unlocks the disguise, and drops the flag", () => {
    const up = upgradeBundleSpecies(emptyBundle({
      species: [
        { id: "flagged", speed: { walk: 30 }, features: { "1": ["t"] }, is_shapeshifter: true },
        { id: "plain", speed: { walk: 30 }, features: {}, is_shapeshifter: false },
      ],
    }));
    const [flagged, plain] = up.species!;
    expect(flagged).not.toHaveProperty("is_shapeshifter");
    expect(plain).not.toHaveProperty("is_shapeshifter");
    expect(plain!.features).toEqual({});
    expect(up.species_traits).toHaveLength(1);
    expect(up.species_traits![0]).toMatchObject({ name: "Shapechanger", kind: "species_trait", mechanics: { passive: [{ kind: "unlocks", system: "disguise" }] } });
    // The trait is listed after what the species already had, so its other traits are kept.
    expect((flagged!.features as Record<string, string[]>)["1"]).toEqual(["t", up.species_traits![0]!.id]);
  });

  // Bug caught: an old file's `granted_spells` inserted as it came (the column is gone: the whole import fails) or dropped, which
  // loses every innate spell the species gave.
  it("turns an old file's granted_spells into trait rows holding the spells, at their level and on their subrace", () => {
    const up = upgradeBundleSpecies(emptyBundle({
      species: [{
        id: "tief",
        speed: { walk: 30 },
        features: { "1": ["t"] },
        subraces: [{ name: "Fenborn", description: "", features: {} }],
        granted_spells: [
          { spell_id: "srd_thaumaturgy", spell_name: "Thaumaturgy", uses_per_day: null, min_level: 1, source_label: "Infernal Legacy", subrace: null },
          { spell_id: "srd_hellish-rebuke", uses_per_day: 1, resets_on: "short_rest", min_level: 3, source_label: "Infernal Legacy", subrace: null, casting_ability: "cha" },
          { spell_id: null, spell_name: "Any cantrip", min_level: 1, source_label: "Cantrip", subrace: null },
          { spell_id: "srd_entangle", min_level: 5, source_label: "Fen Magic", subrace: "Fenborn" },
          { spell_id: "srd_gone", min_level: 1, source_label: "Lost", subrace: "No Such Variant" },
        ],
      }],
    }));
    const species = up.species![0]!;
    expect(species).not.toHaveProperty("granted_spells");
    const byId = new Map(up.species_traits!.map((t) => [t.id as string, t]));
    const at = (map: unknown, level: string) => ((map as Record<string, string[]>)[level] ?? []).map((id) => byId.get(id)!);
    expect(at(species.features, "1").slice(1).map((t) => [t.name, t.mechanics])).toEqual([
      ["Infernal Legacy", { grants: { spells: [{ spell_id: "srd_thaumaturgy" }] } }],
      ["Cantrip", {}],
    ]);
    expect(at(species.features, "1")[2]!.description).toContain("a spell of your choice");
    expect(at(species.features, "3").map((t) => [t.name, t.mechanics])).toEqual([
      ["Infernal Legacy", { grants: { spells: [{ spell_id: "srd_hellish-rebuke", casting_ability: "cha", free_cast: { uses: 1, resets_on: "short_rest" } }] } }],
    ]);
    const sub = (species.subraces as Row[])[0]!;
    expect(at(sub.features, "5").map((t) => [t.name, t.mechanics])).toEqual([["Fen Magic", { grants: { spells: [{ spell_id: "srd_entangle" }] } }]]);
    // A variant the species no longer has gives its spells to nobody, as the old list did.
    expect(up.species_traits!.some((t) => t.name === "Lost")).toBe(false);
  });

  it("adds no second trait to a flagged species whose bundled trait already unlocks the disguise", () => {
    const loom = { id: "t", name: "Face Loom", kind: "species_trait", mechanics: { passive: [{ kind: "unlocks", system: "disguise" }] } };
    const up = upgradeBundleSpecies(emptyBundle({
      species: [{ id: "s", speed: { walk: 30 }, features: { "1": ["t"] }, is_shapeshifter: true }],
      species_traits: [loom],
    }));
    expect(up.species_traits).toEqual([loom]);
    expect(up.species![0]).not.toHaveProperty("is_shapeshifter");
  });

  // Bug caught: the species arriving with the exporter's trait ids, which name rows the importer cannot read, so every trait
  // of an imported species would vanish. Each id becomes the importer's own copy of the row that travelled with it.
  it("points a species and its subraces at the importer's own copies of their trait rows", () => {
    const ctx: ImportRemapCtx = { idMap: new Map([["t-old", "t-new"], ["s-old", "s-new"]]), campaignId: "camp-new", userId: "dm-importer" };
    const row = remapSpeciesForImport(
      { id: "sp-1", speed: { walk: 30 }, features: { "1": ["t-old"] }, subraces: [{ name: "A", description: "", features: { "1": ["s-old"] } }] },
      ctx,
    );
    expect(row.features).toEqual({ "1": ["t-new"] });
    expect(row.subraces).toEqual([{ name: "A", description: "", features: { "1": ["s-new"] } }]);
    expect(remapSpeciesTraitForImport({ id: "t-old", name: "Heft", kind: "species_trait", campaign_id: "camp-old", user_id: "dm-old" }, ctx))
      .toEqual({ id: "t-new", name: "Heft", kind: "species_trait", campaign_id: "camp-new", user_id: "dm-importer" });
  });

  it("keeps a bundled species' own speed, or one its subraces all carry", () => {
    const ctx: ImportRemapCtx = { idMap: new Map(), campaignId: "camp-new", userId: "dm-importer" };
    expect(remapSpeciesForImport({ id: "a", speed: { walk: 25, swim: 30 } }, ctx).speed).toEqual({ walk: 25, swim: 30 });
    const subraces = [{ name: "Dwarf Heritage", description: "", traits: [], speed: { walk: 25 } }];
    expect(remapSpeciesForImport({ id: "b", speed: null, subraces }, ctx).speed).toBeNull();
  });

  it("adds 30 ft walking to a bundled species without one, keeping its other modes", () => {
    const ctx: ImportRemapCtx = { idMap: new Map(), campaignId: "camp-new", userId: "dm-importer" };
    expect(remapSpeciesForImport({ id: "c", speed: { fly: 30 } }, ctx).speed).toEqual({ fly: 30, walk: 30 });
  });
});

describe("remapCharacterClassForImport", () => {
  const idMap = new Map([["cc-1", "cc-fresh"], ["pm-1", "pm-fresh"]]);
  const baseCtx: ImportRemapCtx = { idMap, campaignId: "camp-new", userId: "dm-importer" };
  const systemPinnedRow = {
    id: "cc-1",
    party_member_id: "pm-1",
    class_name: "Wizard",
    class_definition_id: "sys-def-1",
    class_definition_kind: "system",
    subclass_definition_id: null,
    levels: 5,
  };

  it("travels a system class_definition_id pin unchanged", () => {
    const result = remapCharacterClassForImport(systemPinnedRow, baseCtx);
    expect(result.class_definition_id).toBe("sys-def-1");
    expect(result.class_definition_kind).toBe("system");
  });

  it("remaps a custom class_definition_id through the idMap", () => {
    const customIdMap = new Map([...idMap, ["custom-def-1", "custom-def-fresh"]]);
    const result = remapCharacterClassForImport(
      { ...systemPinnedRow, class_definition_id: "custom-def-1", class_definition_kind: "custom" },
      { ...baseCtx, idMap: customIdMap },
    );
    expect(result.class_definition_id).toBe("custom-def-fresh");
    expect(result.class_definition_kind).toBe("custom");
  });
});


describe("executeImport into a new campaign", () => {
  // Bug: a Generic bundle made a campaign with the five 5e coins, the column's default.
  it("starts the new campaign with its system's coins", async () => {
    auth.user = { id: "importer" };
    fake.reset();
    await executeImport({ bundle: emptyBundle({ game_system: "generic" }), includeTypes: new Set(), campaignId: null, newCampaignName: "Fresh" });
    const [row] = fake.rows("campaigns");
    expect(row).toMatchObject({ name: "Fresh", game_system: "generic" });
    expect((row.currency as { denominations: { key: string }[] }).denominations.map((d) => d.key)).toEqual(["coin"]);
  });
});

describe("a bundle written before a column was dropped", () => {
  // Bug: every bundle with an item in it, exported before 30 Nov 2026, failed whole on `armor_class`.
  it("imports its items, with their armor as data and no key the table lacks", async () => {
    auth.user = { id: "importer" };
    fake.reset();
    fake.seed("campaigns", [{ id: "camp-new", game_system: "dnd5e-2014" }]);
    const bundle = emptyBundle({ items: [{ id: "i1", name: "Chain Mail", item_type: "armor", armor_class: "16", some_old_column: 1 }] });
    await executeImport({ bundle, includeTypes: new Set(["items"]), campaignId: "camp-new" });
    const [item] = fake.rows("items");
    expect(item).toMatchObject({ name: "Chain Mail", armor: { kind: "body", category: "heavy", base: 16, dex: "none" }, campaign_id: "camp-new" });
    expect(item).not.toHaveProperty("armor_class");
    expect(item).not.toHaveProperty("some_old_column");
  });
});

describe("a character's levels in an imported bundle (#1298)", () => {
  const cleric = { id: "cc1", party_member_id: "pm1", class_name: "Cleric", class_definition_id: "sys-cleric", class_definition_kind: "system", levels: 2, is_primary: true };

  async function importWith(bundle: GrimoireBundle): Promise<{ args: Record<string, unknown> }[]> {
    auth.user = { id: "importer" };
    fake.reset();
    fake.seed("campaigns", [{ id: "camp-new", game_system: "dnd5e-2014" }]);
    fake.onRpc("restore_level_grants", () => null);
    await executeImport({ bundle, includeTypes: new Set(["party_members"]), campaignId: "camp-new" });
    return fake.calls.filter((c) => c.kind === "rpc" && c.target === "restore_level_grants").map((c) => ({ args: c.payload as Record<string, unknown> }));
  }

  // Bug caught: arrival gives an imported character a start level beside its class rows, so a Cleric 2 came in holding a third level to spend.
  it("replaces what arrival gave with the levels an old bundle's columns and class rows say", async () => {
    const bundle = emptyBundle({
      party_members: [{ id: "pm1", name: "Ayla", ruleset: "2014", unspent_levels: 1, level_choices: { "2": { class_name: "Cleric", hp_gained: 5 } } }],
      character_classes: [cleric],
    });
    const calls = await importWith(bundle);
    expect(calls).toHaveLength(1);
    const [{ args }] = calls;
    const [restored] = fake.rows("party_members");
    expect(args.p_member_id).toBe(restored?.id);
    expect(args.p_member_id).not.toBe("pm1");
    expect((args.p_grants as { level: number | null }[]).map((g) => g.level)).toEqual([1, 2, null]);
    expect((args.p_grants as { record: unknown }[])[1]?.record).toEqual({ class_name: "Cleric", hp_gained: 5 });
  });

  it("restores a new bundle's own grants as they are", async () => {
    const bundle = emptyBundle({
      party_members: [{ id: "pm1", name: "Ayla", ruleset: "2014" }],
      character_classes: [cleric],
      level_grants: [
        { party_member_id: "pm1", source: "dm", taken_back_at: null, level: 1, record: null },
        { party_member_id: "pm1", source: "dm", taken_back_at: null, level: 2, record: null },
      ],
    });
    const [{ args }] = await importWith(bundle);
    expect((args.p_grants as { source: string }[]).map((g) => g.source)).toEqual(["dm", "dm"]);
    // Bug caught: class rows inserted on top of the levels arrival gave, which passes level 20 and aborts the import.
    const order = fake.calls.map((c) => c.target);
    expect(order.indexOf("restore_level_grants")).toBeGreaterThan(order.indexOf("party_members"));
    expect(order.indexOf("restore_level_grants")).toBeLessThan(order.indexOf("character_classes"));
  });
});

describe("scriptorium books in a bundle", () => {
  const doc = (over: Record<string, unknown> = {}) => ({
    id: "doc-1", title: "Session 1 Recap", kind: "book", word_count: 9, audience: "members", audience_members: ["pm-source"], drawn_for: "players", page_furniture: [], ...over,
  });
  const chapter = (id: string, over: Record<string, unknown> = {}) => ({
    id, document_id: "doc-1", position: 0, title: "", word_count: 0,
    content: { type: "doc", content: [{ type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "One" }] }] },
    ...over,
  });
  const picture = (chapterId: string) => ({
    id: "fx-1", kind: "watermark", anchor: { type: "page", chapterId, page: 2 }, x: 0, y: 0, width: 30, z: "under", props: {},
  });

  async function importBooks(bundle: GrimoireBundle) {
    auth.user = { id: "importer" };
    fake.reset();
    fake.seed("campaigns", [{ id: "camp-new", game_system: "dnd5e-2014" }]);
    await executeImport({ bundle, includeTypes: new Set(["scriptorium_documents"]), campaignId: "camp-new" });
    return { books: fake.rows("scriptorium_documents"), chapters: fake.rows("scriptorium_chapters") };
  }

  it("gives the chapters the new book's id, not the exporter's", async () => {
    const { books, chapters } = await importBooks(
      emptyBundle({ scriptorium_documents: [doc()], scriptorium_chapters: [chapter("ch-1"), chapter("ch-2", { position: 1 })] }),
    );
    expect(books).toHaveLength(1);
    expect(books[0].id).not.toBe("doc-1");
    expect(chapters.map((c) => c.document_id)).toEqual([books[0].id, books[0].id]);
    expect(chapters.map((c) => c.position)).toEqual([0, 1]);
    expect(chapters.every((c) => c.id !== "ch-1" && c.id !== "ch-2")).toBe(true);
  });

  it("a page-anchored picture follows its chapter to the new id", async () => {
    const { books, chapters } = await importBooks(
      emptyBundle({
        scriptorium_documents: [doc({ page_furniture: [picture("ch-2")] })],
        scriptorium_chapters: [chapter("ch-1"), chapter("ch-2", { position: 1 })],
      }),
    );
    const anchor = (books[0].page_furniture as { anchor: { chapterId: string } }[])[0].anchor;
    expect(anchor.chapterId).toBe(chapters[1].id);
  });

  it("drops a picture pinned to a chapter the file does not carry, rather than aiming it at another account's chapter", async () => {
    const { books } = await importBooks(
      emptyBundle({ scriptorium_documents: [doc({ page_furniture: [picture("ch-elsewhere")] })], scriptorium_chapters: [chapter("ch-1")] }),
    );
    expect(books[0].page_furniture).toEqual([]);
  });

  it("imports with an empty audience, the owner set to the importer, and no word_count of its own", async () => {
    const { books } = await importBooks(emptyBundle({ scriptorium_documents: [doc()], scriptorium_chapters: [chapter("ch-1")] }));
    expect(books[0]).toMatchObject({ audience: "nobody", audience_members: [], drawn_for: "players" });
    expect(books[0].user_id).toBe("importer");
    expect(books[0]).not.toHaveProperty("word_count");
  });

  // Bug caught: an older file's text audience ('players') inserted into the enum column (the whole import fails) or lost
  // (the book is then drawn for the DM), and its latch left on the insert.
  it("an older file's book keeps what it was drawn for and imports as nobody", async () => {
    const old = doc({ audience: "dm", player_visible_to: ["pm-source"], shared_with_party: true, drawn_for: undefined });
    const { books } = await importBooks(emptyBundle({ scriptorium_documents: [old], scriptorium_chapters: [chapter("ch-1")] }));
    expect(books[0]).toMatchObject({ audience: "nobody", audience_members: [], drawn_for: "dm" });
    expect(books[0]).not.toHaveProperty("player_visible_to");
    expect(books[0]).not.toHaveProperty("shared_with_party");
  });

  it("an old bundle with document content imports as one chapter", async () => {
    const { books, chapters } = await importBooks(
      emptyBundle({
        scriptorium_documents: [
          doc({ id: "old-1", content: "<h1>Old Adventure</h1><p>Body of it.</p>" }),
          doc({ id: "old-2", content: JSON.stringify({ type: "doc", content: [{ type: "paragraph" }] }) }),
          doc({ id: "old-3", content: null }),
        ],
      }),
    );
    expect(books).toHaveLength(3);
    expect(books.every((b) => !("content" in b))).toBe(true);
    expect(chapters).toHaveLength(3);
    const first = chapters.find((c) => c.document_id === books[0].id)!;
    expect(first.title).toBe("Old Adventure");
    expect(first.position).toBe(0);
    expect((first.content as { content: { type: string }[] }).content.map((n) => n.type)).toEqual(["heading", "paragraph"]);
    expect(first.word_count).toBe(5);
  });

  it("ignores chapters whose book is not in the file", async () => {
    const { chapters } = await importBooks(
      emptyBundle({ scriptorium_documents: [doc()], scriptorium_chapters: [chapter("ch-1"), chapter("ch-x", { document_id: "doc-gone" })] }),
    );
    expect(chapters).toHaveLength(1);
  });

  it("exports a book with its chapters, minus their timestamps", async () => {
    fake.reset();
    fake.seed("campaigns", [{ id: "c1", game_system: "dnd5e-2024", allows_mixed_rulesets: false }]);
    fake.seed("scriptorium_documents", [{ ...doc(), user_id: "exporter", campaign_id: "c1", created_at: "x", updated_at: "y" }]);
    fake.seed("scriptorium_chapters", [
      { ...chapter("ch-1"), created_at: "x", updated_at: "y" },
      { ...chapter("ch-z", { document_id: "doc-other" }) },
    ]);
    const bundle = await buildBundle({
      campaignId: "c1", name: "Mere", description: "", selection: new Map([["scriptorium_documents", ["doc-1"]]]),
    });
    expect(bundle.scriptorium_chapters?.map((c) => c.id)).toEqual(["ch-1"]);
    expect(bundle.scriptorium_chapters?.[0]).not.toHaveProperty("created_at");
  });
});

describe("character round-trip (export → import)", () => {
  it("lands unassigned, keeps class/level/spells, remaps FKs", () => {
    // ── A character as it lives in the source DB ────────────────────────────
    const dbMember = {
      id: "pm-1",
      user_id: "dm-source",
      campaign_id: "camp-source",
      owner_user_id: "dm-source",
      created_at: "2026-01-01",
      updated_at: "2026-01-02",
      name: "Brannor Vex",
      species_id: "sp-1",
      disguise_species_id: "sp-2",
      current_location_id: "loc-not-bundled",
      max_hp: 58,
      ruleset: "2014",
    };
    const dbSpeciesTrue = { id: "sp-1", user_id: "dm-source", campaign_id: "camp-source", name: "Tiefling" };
    const dbSpeciesDisg = { id: "sp-2", user_id: "dm-source", campaign_id: null, name: "Human" };
    const dbClasses = [
      { id: "cc-1", party_member_id: "pm-1", class_name: "Wizard", subclass_name: "Evocation", class_definition_id: "sys-wiz", class_definition_kind: "system", levels: 5, is_primary: true },
      { id: "cc-2", party_member_id: "pm-1", class_name: "Fighter", subclass_name: null, class_definition_id: "sys-fig", class_definition_kind: "system", levels: 2, is_primary: false },
    ];
    const dbCustomClass = { id: "cclass-1", class_name: "Wizard", hit_die: 6, features: {} };
    const dbCustomSubclass = { id: "csub-1", class_name: "Wizard", subclass_name: "Evocation", features: {} };
    const dbCustomSpell = { id: "spell-1", user_id: "dm-source", campaign_id: "camp-source", name: "Vex's Bolt" };
    const dbCharSpells = [
      // Custom spell — UUID-keyed, travels in the bundle and must be remapped.
      { id: "cs-1", party_member_id: "pm-1", spell_id: "spell-1", source_class_id: "cc-1", is_prepared: true, source_type: "class" },
      // SRD spell — global slug, must be preserved verbatim (no remap).
      { id: "cs-2", party_member_id: "pm-1", spell_id: "srd_fireball", source_class_id: "cc-1", is_prepared: false, source_type: "class" },
      // Orphaned spell — references a spell not in the bundle (not srd_ and not in idMap).
      // This row must be dropped during import.
      { id: "cs-3", party_member_id: "pm-1", spell_id: "spell-orphaned", source_class_id: "cc-1", is_prepared: false, source_type: "class" },
    ];

    // ── Export: strip into a bundle ─────────────────────────────────────────
    const bundle = emptyBundle({
      party_members: [stripPartyMemberRow(dbMember)],
      character_classes: dbClasses,
      character_spells: dbCharSpells,
      custom_classes: [dbCustomClass],
      custom_subclasses: [dbCustomSubclass],
      species: [dbSpeciesTrue, dbSpeciesDisg],
      spells: [dbCustomSpell],
    });

    // ── Import: remap into a fresh campaign owned by a different DM ──────────
    const idMap = buildIdMap(bundle);
    const ctx: ImportRemapCtx = { idMap, campaignId: "camp-new", userId: "dm-importer" };

    const species = bundle.species!.map((s) => remapSpeciesForImport(s, ctx));
    const spells = bundle.spells!.map((s) => remapSpellForImport(s, ctx));
    const member = remapPartyMemberForImport(bundle.party_members![0], ctx);
    const classes = bundle.character_classes!.map((c) => remapCharacterClassForImport(c, ctx));
    const customClasses = bundle.custom_classes!.map((c) => remapCustomClassForImport(c, ctx));
    const customSubs = bundle.custom_subclasses!.map((c) => remapCustomSubclassForImport(c, ctx));

    // Simulate executeImport's table-resolved filter: shared IDs come from the
    // shared table lookup; bundled custom IDs come from idMap.
    const sharedSpellIds = new Set(["srd_fireball"]);
    const charSpells = bundle.character_spells!
      .filter((cs) => {
        const sid = cs.spell_id as string | null;
        if (!sid) return false;
        return sharedSpellIds.has(sid) || idMap.has(sid); // bundled custom spell
      })
      .map((cs) => remapCharacterSpellForImport(cs, ctx));


    // Lands unassigned (DM character), in the new campaign, owned by importer.
    expect(member.owner_user_id).toBeNull();
    expect(member.campaign_id).toBe("camp-new");
    expect(member.user_id).toBe("dm-importer");
    expect(member.id).toBe(idMap.get("pm-1"));
    expect(member.name).toBe("Brannor Vex");
    // The level is derived (from the class rows and the levels it holds): none of the columns it was once kept in rides along.
    expect(member).not.toHaveProperty("level");
    expect(member).not.toHaveProperty("unspent_levels");
    expect(member.max_hp).toBe(58);

    // species_id + disguise_species_id remap to the imported species rows.
    expect(member.species_id).toBe(idMap.get("sp-1"));
    expect(member.disguise_species_id).toBe(idMap.get("sp-2"));
    expect(species[0].id).toBe(idMap.get("sp-1"));
    expect(species.every((s) => s.campaign_id === "camp-new" && s.user_id === "dm-importer")).toBe(true);

    // A location that didn't travel resolves to null, not a dangling FK.
    expect(member.current_location_id).toBeNull();

    // Classes keep their data and repoint at the new character.
    expect(classes.map((c) => c.party_member_id)).toEqual([idMap.get("pm-1"), idMap.get("pm-1")]);
    expect(classes.map((c) => c.class_name)).toEqual(["Wizard", "Fighter"]);
    expect(classes.map((c) => c.levels)).toEqual([5, 2]);

    // Custom class definitions travel with fresh ids + ownership.
    expect(customClasses[0].id).toBe(idMap.get("cclass-1"));
    expect(customClasses[0].campaign_id).toBe("camp-new");
    expect(customClasses[0].user_id).toBe("dm-importer");
    expect(customClasses[0].class_name).toBe("Wizard");

    // Custom subclasses keep their text names (no UUID FK to remap).
    expect(customSubs[0].id).toBe(idMap.get("csub-1"));
    expect(customSubs[0].campaign_id).toBe("camp-new");
    expect(customSubs[0].user_id).toBe("dm-importer");
    expect(customSubs[0].class_name).toBe("Wizard");
    expect(customSubs[0].subclass_name).toBe("Evocation");

    // Spells: custom remapped, SRD preserved, class link + prepared-state kept.
    // Orphaned spell (cs-3) is dropped — only 2 rows survive.
    expect(charSpells).toHaveLength(2);
    expect(charSpells.every((cs) => cs.party_member_id === idMap.get("pm-1"))).toBe(true);
    expect(charSpells.every((cs) => cs.source_class_id === idMap.get("cc-1"))).toBe(true);
    expect(charSpells[0].spell_id).toBe(idMap.get("spell-1"));
    expect(spells[0].id).toBe(idMap.get("spell-1"));
    expect(spells[0].campaign_id).toBe("camp-new");
    expect(charSpells[1].spell_id).toBe("srd_fireball");
    expect(charSpells[0].is_prepared).toBe(true);
    expect(charSpells[1].is_prepared).toBe(false);
  });
});

describe("assertBundleCarriesCharacterEditions", () => {
  const member = { id: "pm-1", name: "Brannor", ruleset: "2024" };
  const pinned = { id: "cc-1", party_member_id: "pm-1", class_definition_id: "sys-1", class_definition_kind: "system" };

  it("accepts a bundle shaped the way buildBundle writes one", () => {
    const bundle = emptyBundle({
      game_system: "dnd5e-2024",
      party_members: [stripPartyMemberRow({ ...member, user_id: "u", campaign_id: "c" })],
      character_classes: [pinned],
    });
    expect(() => assertBundleCarriesCharacterEditions(bundle)).not.toThrow();
  });

  it("refuses a bundle that does not record the campaign's game system", () => {
    const bundle = emptyBundle();
    delete (bundle as { game_system?: unknown }).game_system;
    expect(() => assertBundleCarriesCharacterEditions(bundle)).toThrow(/older version of Grimoire/);
  });

  it("refuses a party member without its own edition", () => {
    const bundle = emptyBundle({ party_members: [{ id: "pm-1", name: "Old" }] });
    expect(() => assertBundleCarriesCharacterEditions(bundle)).toThrow(/do not record their edition/);
  });

  // Fails if the check is dropped: the character is imported classless, because `class` is stripped on insert.
  it("refuses a character that names a class but has no class row", () => {
    const bundle = emptyBundle({ party_members: [{ ...member, class: "Wizard" }], character_classes: [] });
    expect(() => assertBundleCarriesCharacterEditions(bundle)).toThrow(/Brannor/);
  });

  it("refuses a class row without a pin", () => {
    const bundle = emptyBundle({
      party_members: [member],
      character_classes: [{ id: "cc-1", party_member_id: "pm-1", class_name: "Wizard", class_definition_id: null, class_definition_kind: null }],
    });
    expect(() => assertBundleCarriesCharacterEditions(bundle)).toThrow(/not linked to a class definition/);
  });

  const custom = { id: "cc-2", party_member_id: "pm-1", class_definition_id: "cust-1", class_definition_kind: "custom", subclass_definition_id: "sub-1", subclass_name: "Ash" };

  it("accepts a custom pin whose class and subclass the file carries", () => {
    const bundle = emptyBundle({
      game_system: "dnd5e-2024",
      party_members: [member],
      character_classes: [custom],
      custom_classes: [{ id: "cust-1" }],
      custom_subclasses: [{ id: "sub-1" }],
    });
    expect(() => assertBundleCarriesCharacterEditions(bundle)).not.toThrow();
  });

  it("refuses a custom class pin the file does not carry", () => {
    const bundle = emptyBundle({
      game_system: "dnd5e-2024",
      party_members: [member],
      character_classes: [{ ...custom, subclass_definition_id: null, subclass_name: null }],
      custom_classes: [{ id: "other" }],
    });
    expect(() => assertBundleCarriesCharacterEditions(bundle)).toThrow(/file is incomplete: 1 character class/);
  });

  it("refuses a subclass pin the file does not carry", () => {
    const bundle = emptyBundle({
      game_system: "dnd5e-2024",
      party_members: [member],
      character_classes: [custom],
      custom_classes: [{ id: "cust-1" }],
    });
    expect(() => assertBundleCarriesCharacterEditions(bundle)).toThrow(/file is incomplete/);
  });
});

describe("world links in a bundle (#1084)", () => {
  const link = (id: string, from: [string, string], to: [string, string]) => ({
    id,
    user_id: "u",
    campaign_id: "c",
    from_kind: from[0],
    [`from_${from[0]}_id`]: from[1],
    to_kind: to[0],
    [`to_${to[0]}_id`]: to[1],
    from_id: from[1],
    to_id: to[1],
    type: "ally",
    note: "",
    told: "",
    audience: "members",
    audience_members: ["pm-1"],
    ai_provenance: null,
  });

  it("exports a link once, only when both ends are bundled, without owner and with the audience reset to nobody", () => {
    const inBundle = (kind: string, id: string) => kind === "npc" && id !== "npc-out";
    const both = link("l-1", ["npc", "a"], ["npc", "b"]);
    const out = bundledLinks([both, both, link("l-2", ["npc", "a"], ["npc", "npc-out"])], inBundle);
    expect(out).toHaveLength(1);
    expect(out[0]).not.toHaveProperty("user_id");
    expect(out[0]).not.toHaveProperty("from_id");
    expect(out[0]).toMatchObject({ audience: "nobody", audience_members: [] });
  });

  it("imports links remapped, with an audience of nobody, and drops one whose end type was not imported", () => {
    const bundle = emptyBundle({
      npcs: [{ id: "a" }, { id: "b" }],
      factions: [{ id: "f" }],
      world_links: [link("l-1", ["npc", "a"], ["npc", "b"]), link("l-2", ["npc", "a"], ["faction", "f"])],
    });
    const idMap = buildIdMap(bundle);
    const rows = bundleLinkRows(bundle, idMap, new Set(["npc"]), "camp", "me");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ from_npc_id: idMap.get("a"), to_npc_id: idMap.get("b"), campaign_id: "camp", user_id: "me", audience: "nobody", audience_members: [] });
  });

  it("turns a bundle's old tie tables into links", () => {
    const bundle = emptyBundle({
      npcs: [{ id: "a" }, { id: "b" }],
      npc_relationships: [{ id: "r", npc_id: "a", related_npc_id: "b", relationship_type: "enemy", notes: null }],
    });
    const rows = bundleLinkRows(bundle, buildIdMap(bundle), new Set(["npc"]), "camp", "me");
    expect(rows.map((r) => r.type)).toEqual(["enemy"]);
  });

  it("does not turn a legacy family bond into a contact link as well as a kin link", () => {
    const bundle = emptyBundle({
      npcs: [{ id: "a" }, { id: "b" }],
      npc_relationships: [{ id: "r", npc_id: "a", related_npc_id: "b", relationship_type: "family", notes: null }],
    });
    const rows = bundleLinkRows(bundle, buildIdMap(bundle), new Set(["npc"]), "camp", "me");
    expect(rows).toEqual([]);
  });
});

describe("buildBundle", () => {
  beforeEach(() => {
    fake.reset();
    fake.seed("campaigns", [{ id: "c1", game_system: "dnd5e-2024", allows_mixed_rulesets: true }]);
  });

  const owned = (id: string, over: Record<string, unknown> = {}) => ({
    id, user_id: "exporter", campaign_id: "c1", created_at: "x", updated_at: "y", name: id, ...over,
  });

  it("carries only the selected rows, stripped of owner, campaign and timestamps, with the campaign's edition", async () => {
    fake.seed("npcs", [owned("n1"), owned("n2"), owned("n3")]);
    const bundle = await buildBundle({
      campaignId: "c1",
      name: "Mere",
      description: "",
      selection: new Map([["npcs", ["n1", "n2"]]]),
    });
    expect(bundle.npcs).toEqual([{ id: "n1", name: "n1" }, { id: "n2", name: "n2" }]);
    expect(bundle.game_system).toBe("dnd5e-2024");
    expect(bundle.allows_mixed_rulesets).toBe(true);
    expect(bundle._meta.entity_counts).toEqual({ npcs: 2 });
    expect(bundle).not.toHaveProperty("author");
    expect(bundle).not.toHaveProperty("factions");
  });

  // Bug caught: the bundle carried the account that handed each level out, an id the importer has no business holding.
  it("carries a character's levels as grants, and never who gave them", async () => {
    fake.seed("party_members", [owned("pm1")]);
    fake.seed("level_grants", [
      { id: "g1", party_member_id: "pm1", granted_by: "dm-account", source: "dm", taken_back_at: null, level: 1, record: { class_name: "Cleric" }, created_at: "t", updated_at: "u" },
      { id: "g2", party_member_id: "pm-other", granted_by: null, source: "start", taken_back_at: null, level: null, record: null, created_at: "t", updated_at: "u" },
    ]);
    const bundle = await buildBundle({ campaignId: "c1", name: "Mere", description: "", selection: new Map([["party_members", ["pm1"]]]) });
    expect(bundle.level_grants).toEqual([{ party_member_id: "pm1", source: "dm", taken_back_at: null, level: 1, record: { class_name: "Cleric" }, created_at: "t" }]);
  });

  it("keeps a family link only when both its people travel", async () => {
    fake.seed("npcs", [owned("n1"), owned("n2"), owned("n3")]);
    fake.seed("kin_links", [
      owned("both", { from_npc_id: "n1", to_npc_id: "n2" }),
      owned("one-end-out", { from_npc_id: "n1", to_npc_id: "n3" }),
      owned("into-selection", { from_npc_id: "n3", to_npc_id: "n2" }),
    ]);
    const bundle = await buildBundle({ campaignId: "c1", name: "Mere", description: "", selection: new Map([["npcs", ["n1", "n2"]]]) });
    expect(bundle.kin_links?.map((l) => l.id)).toEqual(["both"]);
  });

  it("never ships the source owner of a character, so the file does not leak who played whom", async () => {
    fake.seed("party_members", [owned("pm1", { owner_user_id: "a-player" })]);
    const bundle = await buildBundle({ campaignId: "c1", name: "Mere", description: "", selection: new Map([["party_members", ["pm1"]]]) });
    expect(bundle.party_members).toEqual([{ id: "pm1", name: "pm1" }]);
  });

  it("travels a faction with its member NPC rows and a location with its store, for the chosen ones only", async () => {
    fake.seed("factions", [owned("f1"), owned("f2")]);
    fake.seed("faction_npcs", [{ id: "fn1", faction_id: "f1", npc_id: "n1" }, { id: "fn2", faction_id: "f2", npc_id: "n1" }]);
    fake.seed("locations", [owned("l1"), owned("l2")]);
    fake.seed("store_items", [{ id: "s1", location_id: "l1" }, { id: "s2", location_id: "l2" }]);
    const bundle = await buildBundle({
      campaignId: "c1",
      name: "Mere",
      description: "",
      author: "Jeffrey",
      selection: new Map([["factions", ["f1"]], ["locations", ["l1"]]]),
    });
    expect(bundle.faction_npcs?.map((r) => r.id)).toEqual(["fn1"]);
    expect(bundle.store_items?.map((r) => r.id)).toEqual(["s1"]);
    expect(bundle.author).toBe("Jeffrey");
  });

  it("refuses when the source campaign cannot be read, rather than writing a bundle with no edition", async () => {
    fake.reset();
    await expect(
      buildBundle({ campaignId: "c1", name: "Mere", description: "", selection: new Map() }),
    ).rejects.toThrow("Failed to read source campaign");
  });
});

describe("the homebrew spells a species' traits give, in a bundle (#911 wave 10)", () => {
  const SPELL = "11111111-1111-4111-8111-111111111111";
  beforeEach(() => {
    fake.reset();
    auth.user = { id: "importer" };
    fake.seed("campaigns", [{ id: "camp-new", game_system: "dnd5e-2024" }, { id: "c1", game_system: "dnd5e-2024", allows_mixed_rulesets: false }]);
  });
  const species = { id: "sp1", name: "Saltborn", speed: { walk: 30 }, features: { "1": ["t1"] }, subraces: null };
  const trait = { id: "t1", name: "Born Salt", kind: "species_trait", mechanics: { passive: [], grants: { spells: [{ spell_id: SPELL, casting_ability: "cha" }, { spell_id: "srd_light" }] } } };
  const bundle = () => emptyBundle({ game_system: "dnd5e-2024", species: [species], species_traits: [trait], spells: [{ id: SPELL, name: "Salt Light" }, { id: "22222222-2222-4222-8222-222222222222", name: "Unrelated" }] });

  // Bug caught: the imported trait named the exporter's spell, so it gave nobody the spell, or gave it beside the imported one.
  it("points the imported trait at the imported spell, which is there before it, and brings no other spell", async () => {
    await executeImport({ bundle: bundle(), includeTypes: new Set(["species"]), campaignId: "camp-new" });
    const spells = fake.rows("spells");
    expect(spells.map((sp) => sp.name)).toEqual(["Salt Light"]);
    expect(spells[0]?.id).not.toBe(SPELL);
    expect(fake.rows("class_features")[0]?.mechanics).toEqual({ passive: [], grants: { spells: [{ spell_id: spells[0]?.id, casting_ability: "cha" }, { spell_id: "srd_light" }] } });
    const order = fake.calls.map((c) => c.target);
    expect(order).toContain("spells");
    expect(order.indexOf("spells")).toBeLessThan(order.indexOf("class_features"));
  });

  it("brings no spell for a species the importer already has", async () => {
    fake.seed("species", [{ id: "mine", user_id: "importer", name: "Saltborn" }]);
    await executeImport({ bundle: bundle(), includeTypes: new Set(["species"]), campaignId: "camp-new" });
    expect(fake.rows("spells")).toEqual([]);
  });

  // Bug caught: a species exported without its characters left its spells behind.
  it("carries them with an exported species, and no library spell", async () => {
    fake.seed("species", [{ ...species, user_id: "exporter", campaign_id: "c1" }]);
    fake.seed("class_features", [{ ...trait, user_id: "exporter", campaign_id: "c1" }]);
    fake.seed("spells", [{ id: SPELL, user_id: "exporter", campaign_id: "c1", name: "Salt Light" }]);
    const made = await buildBundle({ campaignId: "c1", name: "Mere", description: "", selection: new Map([["species", ["sp1"]]]) });
    expect(made.spells?.map((sp) => sp.id)).toEqual([SPELL]);
  });
});

describe("deities and pantheons in a bundle (#1119)", () => {
  beforeEach(() => {
    fake.reset();
    fake.seed("campaigns", [{ id: "c1", game_system: "dnd5e-2024", allows_mixed_rulesets: false }]);
    auth.user = null;
  });

  const owned = (id: string, over: Record<string, unknown> = {}) => ({
    id, user_id: "exporter", campaign_id: "c1", created_at: "x", updated_at: "y", name: id, audience: "members", audience_members: ["pm-x"], ...over,
  });

  it("carries the god a bundled character worships, and that god's pantheon, with no audience", async () => {
    fake.seed("party_members", [owned("pm1", { deity_id: "d1", ruleset: "2024" })]);
    fake.seed("deities", [owned("d1", { pantheon_id: "p1" }), owned("d2", { pantheon_id: "p2" })]);
    fake.seed("pantheons", [owned("p1"), owned("p2")]);
    const bundle = await buildBundle({ campaignId: "c1", name: "Sothery", description: "", selection: new Map([["party_members", ["pm1"]]]) });
    expect(bundle.deities?.map((d) => d.id)).toEqual(["d1"]);
    expect(bundle.pantheons?.map((p) => p.id)).toEqual(["p1"]);
    expect(bundle.deities?.[0]).toMatchObject({ audience: "nobody", audience_members: [] });
    // The import dialog offers a category only when the file counts it.
    expect(bundle._meta.entity_counts).toMatchObject({ deities: 1, pantheons: 1 });
  });

  it("carries a link between a bundled NPC and a bundled deity", async () => {
    fake.seed("npcs", [owned("n1")]);
    fake.seed("deities", [owned("d1", { pantheon_id: null })]);
    fake.seed("world_links", [
      { id: "l1", from_kind: "npc", from_npc_id: "n1", to_kind: "deity", to_deity_id: "d1", type: "worships", audience: "nobody", audience_members: [] },
    ]);
    const bundle = await buildBundle({
      campaignId: "c1", name: "Sothery", description: "", selection: new Map([["npcs", ["n1"]], ["deities", ["d1"]]]),
    });
    expect(bundle.world_links?.map((l) => l.id)).toEqual(["l1"]);
  });

  it("importing only the characters still brings their god and its pantheon, and points the character at the imported god", async () => {
    auth.user = { id: "importer" };
    fake.seed("campaigns", [{ id: "camp-new", game_system: "dnd5e-2024" }]);
    fake.onRpc("restore_level_grants", () => null);
    const bundle = emptyBundle({
      game_system: "dnd5e-2024",
      party_members: [{ id: "pm1", name: "Pip", ruleset: "2024", deity_id: "d1" }],
      deities: [{ id: "d1", name: "The Kettle Witch", pantheon_id: "p1", audience: "nobody", audience_members: [] }],
      pantheons: [{ id: "p1", name: "The Hearth", audience: "nobody", audience_members: [] }],
    });
    await executeImport({ bundle, includeTypes: new Set(["party_members"]), campaignId: "camp-new" });

    const [deity] = fake.rows("deities");
    const [pantheon] = fake.rows("pantheons");
    const [member] = fake.rows("party_members");
    expect(deity).toMatchObject({ name: "The Kettle Witch", campaign_id: "camp-new", user_id: "importer", pantheon_id: pantheon.id });
    expect(deity.id).not.toBe("d1");
    expect(pantheon.id).not.toBe("p1");
    expect(member.deity_id).toBe(deity.id);
  });

  it("a character whose god did not travel imports with no god, never the exporter's row", () => {
    const ctx: ImportRemapCtx = { idMap: buildIdMap(emptyBundle()), campaignId: "camp-new", userId: "importer" };
    expect(remapPartyMemberForImport({ id: "pm1", ruleset: "2024", deity_id: "d-exporters" }, ctx).deity_id).toBeNull();
  });
});

describe("a bundle written before #1292 6b imports with nobody told (#1292 PR 6b)", () => {
  beforeEach(() => {
    fake.reset();
    auth.user = { id: "importer" };
    fake.seed("campaigns", [{ id: "camp-new", game_system: "dnd5e-2024" }]);
  });

  it("drops player_visible_to and the latch and starts every world row at nobody, even one the exporter had shared with the party", async () => {
    const old = { player_visible_to: ["pm-x"], shared_with_party: true };
    const bundle = emptyBundle({
      game_system: "dnd5e-2024",
      npcs: [{ id: "n1", name: "Bram", ...old }],
      locations: [{ id: "l1", name: "Crypt", ...old }],
      factions: [{ id: "f1", name: "Guild", ...old }],
      faction_npcs: [{ id: "fn1", faction_id: "f1", npc_id: "n1", ...old }],
      pantheons: [{ id: "p1", name: "The Hearth", ...old }],
      deities: [{ id: "d1", name: "The Kettle Witch", pantheon_id: "p1", ...old }],
      notes: [{ id: "no1", title: "Rumour", ...old }],
    });
    await executeImport({
      bundle,
      includeTypes: new Set(["npcs", "locations", "factions", "pantheons", "deities", "notes"]),
      campaignId: "camp-new",
    });
    for (const table of ["npcs", "locations", "factions", "faction_npcs", "pantheons", "deities", "notes"]) {
      const [row] = fake.rows(table);
      expect(row, table).toMatchObject({ audience: "nobody", audience_members: [] });
      expect(row, table).not.toHaveProperty("player_visible_to");
      expect(row, table).not.toHaveProperty("shared_with_party");
    }
  });
});

describe("upgradeBundleCoins (#934)", () => {
  it("turns a version 2 bundle's five-coin characters and encounter pools into coin maps and stamps the current version", () => {
    const old = emptyBundle({
      version: "2",
      party_members: [{ id: "pm", gp: 9, sp: 0, pp: 0, ep: 0, cp: 2 }],
      encounters: [{ id: "e", reward_currency_pools: [{ id: "p", label: "Hoard", gp: 50, pp: 0, ep: 0, sp: 0, cp: 0 }] }],
    });
    const out = upgradeBundleCoins(old);
    expect(out.version).toBe(BUNDLE_FORMAT_VERSION);
    expect(out.party_members).toEqual([{ id: "pm", coins: { gp: 9, cp: 2 } }]);
    expect(out.encounters).toEqual([{ id: "e", reward_currency_pools: [{ id: "p", label: "Hoard", coins: { gp: 50 } }] }]);
  });

  it("hands a current bundle back untouched", () => {
    const bundle = emptyBundle({ party_members: [{ id: "pm", coins: { dollar: 1 } }] });
    expect(upgradeBundleCoins(bundle)).toBe(bundle);
  });
});

describe("what lasts on a character is not carried (#911 wave 10)", () => {
  const lasting = [{ id: "e1", label: "Longstrider", spell_id: "srd_srd_longstrider", by_member: "pm-9", ends: "short_rest", effects: [] }];

  // Bug caught: a bundle carrying `by_member` ids of the table it was written at, which name no character of the table that imports it.
  it("a bundle is written without it", () => {
    expect(stripPartyMemberRow({ id: "pm-1", name: "Brannor", active_effects: lasting })).not.toHaveProperty("active_effects");
    // Bug caught: a bundle carrying a pending rest call to another table.
    expect(stripPartyMemberRow({ id: "pm-1", name: "Brannor", rest_called: "long" })).not.toHaveProperty("rest_called");
  });

  // Bug caught: an import sending a bundle's `active_effects` along (the database blanks them, but the old table's caster ids must not travel).
  it("an import never sends it", () => {
    const ctx = { idMap: new Map(), campaignId: "c", userId: "u" } as unknown as Parameters<typeof remapPartyMemberForImport>[1];
    expect(remapPartyMemberForImport({ id: "pm-1", name: "Brannor", active_effects: lasting }, ctx)).not.toHaveProperty("active_effects");
    expect(remapPartyMemberForImport({ id: "pm-1", name: "Brannor", rest_called: "long" }, ctx)).not.toHaveProperty("rest_called");
  });
});

describe("a bundle's name culture pins (#1449)", () => {
  const own = "aaaaaaaa-0000-4000-8000-000000000001";

  // Bug caught: an imported place, faction or species pinned to the exporter's roll table, which never travelled, so its names
  // fall back silently; or the library culture it names cleared with it.
  it("keeps a library culture and clears a campaign table the bundle does not carry", async () => {
    auth.user = { id: "importer" };
    fake.reset();
    fake.seed("campaigns", [{ id: "camp-new", game_system: "dnd5e-2014" }]);
    const bundle = emptyBundle({
      locations: [
        { id: "l1", name: "Harbour", name_culture_id: "grimoire_names_coastal" },
        { id: "l2", name: "Hold", name_culture_id: own },
      ],
      factions: [{ id: "f1", name: "Guild", name_culture_id: own }],
    });
    await executeImport({ bundle, includeTypes: new Set(["locations", "factions"]), campaignId: "camp-new" });
    const places = fake.rows("locations");
    expect(places.find((l) => l.name === "Harbour")!.name_culture_id).toBe("grimoire_names_coastal");
    expect(places.find((l) => l.name === "Hold")!.name_culture_id).toBeNull();
    expect(fake.rows("factions")[0].name_culture_id).toBeNull();
  });

  it("does the same for a species", () => {
    const ctx: ImportRemapCtx = { idMap: new Map(), campaignId: "camp-new", userId: "importer" };
    expect(remapSpeciesForImport({ id: "s1", name: "Kenku", name_culture_id: "grimoire_names_orcish" }, ctx).name_culture_id).toBe("grimoire_names_orcish");
    expect(remapSpeciesForImport({ id: "s2", name: "Kenku", name_culture_id: own }, ctx).name_culture_id).toBeNull();
  });
});

describe("a bundle's generated map recipe (#1456)", () => {
  // Bug caught: an imported recipe pin still linking to the exporter's place.
  it("keeps the pin and drops its place link", async () => {
    auth.user = { id: "importer" };
    fake.reset();
    fake.seed("campaigns", [{ id: "camp-new", game_system: "dnd5e-2014" }]);
    const map_recipe = { maker: "town", town: { seed: 1, pins: [{ id: "a", kind: "temple", x: 1, y: 2, locationId: "l1" }] } };
    const bundle = emptyBundle({ locations: [{ id: "l1", name: "Town", map_recipe }] });
    await executeImport({ bundle, includeTypes: new Set(["locations"]), campaignId: "camp-new" });
    const [row] = fake.rows("locations");
    // Bug: a raw recipe the column refuses (no hand, no paint) fails the whole batch of places.
    expect(row.map_recipe).toMatchObject({ hand: "surveyor", paint: "watercolour" });
    expect((row.map_recipe as { town: { pins: unknown[] } }).town.pins).toEqual([{ id: "a", kind: "temple", x: 1, y: 2 }]);
  });
});
