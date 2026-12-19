import { settleTraitSpells } from "@/lib/campaign/restoreTraitSpells";
import { onlyExistingColumns } from "@/lib/campaign/existingColumns";
import { upgradeFoldedItems } from "@/lib/campaign/foldedItems";
import { upgradeLegacyInfusions } from "@/lib/campaign/legacyInfusions";
import { upgradeItemArmor, upgradeItemCharges, upgradeItemRation, upgradeItemWornSlot } from "@/lib/campaign/legacyItems";
import { stripRetiredQuestColumns } from "@/lib/quests/retiredQuestColumns";
import { CHAPTER_EXPORT_STRIP, remapBooksForImport } from "@/scriptorium/public/lib/bookTransfer";
import { importableRecipe } from "@/mapwright/public/placeRecipe";
import { ref } from "vue";
import type { Ref } from "vue";
import { computed } from "vue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { supabase, getCurrentUser } from "@/lib/supabase";
import { fromDynamicTable } from "@/lib/supabaseDynamic";
import { queueEmbeddingsInBackground } from "@/lib/queueEmbeddings";
import type { Campaign } from "@/types/campaign.types";
import { defaultCurrencyFor, isGameSystemKey, type GameSystemKey } from "@/systems/registry";
import type { Species, SpeciesSpeed, SpeciesSubrace } from "@/types/species.types";
import { speciesTraitIds } from "@/rules/speciesTraits";
import { isRetiredSpecies, upgradeRetiredSpecies } from "@/lib/library/retiredSpeciesTraits";
import { withWalkSpeed } from "@/rules/speciesStats";
import { isUuid } from "@/lib/library/contentIdentity";
import { downloadBlob } from "@/lib/downloadBlob";
import { legacyTiesToLinks, linkEnd, remapLinkEnds } from "@/lib/campaign/worldLinkTransfer";
import { membersLosingTheirClass } from "@/lib/campaign/legacyClassMirror";
import { exportedLevelGrant, levelGrantsOfFile } from "@/lib/campaign/legacyLevelGrants";
import { restoreLevelGrants } from "@/lib/campaign/restoreLevelGrants";
import { upgradePartyMemberSpellSlots } from "@/lib/campaign/legacySpellSlots";
import { upgradePartyMemberResources } from "@/lib/campaign/legacyResources";
import { upgradeEncounterCoins, upgradePartyMemberCoins } from "@/lib/campaign/legacyCoins";
import { upgradeLegacyGameSystem } from "@/lib/campaign/legacyGameSystem";
import { clearedAudience, clearedDocumentAudience } from "@/lib/campaign/audienceUpgrade";
import { restoredNameCulture } from "@/lib/campaign/nameCulturePin";
import type { LinkKind } from "@edge-shared/worldLinkCatalogue.ts";
import {
  sortByHierarchy,
  buildIdMapFromArrays,
  remapKeep as rLib,
  remapOrNull as rCamp,
  splitLegacyKin,
  freshId,
  type IdMap,
} from "@/lib/campaign/campaignSerialization";

type Row = Record<string, unknown>;

// ── Entity type registry ─────────────────────────────────────────────────────

export const BUNDLE_ENTITY_TYPES = [
  { key: "npcs",                  label: "NPCs",                  nameField: "name",         scope: "campaign" },
  { key: "locations",             label: "Locations",             nameField: "name",         scope: "campaign" },
  { key: "factions",              label: "Factions",              nameField: "name",         scope: "campaign" },
  { key: "quests",                label: "Quests",                nameField: "title",        scope: "campaign" },
  { key: "notes",                 label: "Notes",                 nameField: "title",        scope: "campaign" },
  { key: "encounters",            label: "Encounters",            nameField: "name",         scope: "campaign" },
  { key: "party_members",         label: "Characters",            nameField: "name",         scope: "campaign" },
  { key: "custom_classes",        label: "Custom Classes",        nameField: "class_name",   scope: "campaign" },
  { key: "custom_subclasses",     label: "Custom Subclasses",     nameField: "subclass_name", scope: "campaign" },
  { key: "pantheons",             label: "Pantheons",             nameField: "name",         scope: "campaign" },
  { key: "deities",               label: "Deities",               nameField: "name",         scope: "campaign" },
  { key: "calendar_events",       label: "Calendar Events",       nameField: "title",        scope: "campaign" },
  { key: "monsters",              label: "Homebrew Monsters",     nameField: "name",         scope: "library"  },
  { key: "items",                 label: "Items",                 nameField: "name",         scope: "library"  },
  { key: "spells",                label: "Homebrew Spells",       nameField: "name",         scope: "library"  },
  { key: "species",               label: "Species",               nameField: "name",         scope: "library"  },
  { key: "scriptorium_documents", label: "Scriptorium Docs",      nameField: "title",        scope: "library"  },
] as const;

export type BundleEntityKey = (typeof BUNDLE_ENTITY_TYPES)[number]["key"];

export interface PickerItem {
  id: string;
  label: string;
}

/** The format this app writes. Version 3 (#934) stores coins as campaign-defined maps. */
export const BUNDLE_FORMAT_VERSION = "3";

/** A version 2 bundle carries the five fixed 5e coins and is translated on read (`legacyCoins`). */
const LEGACY_BUNDLE_FORMAT_VERSION = "2";

export interface GrimoireBundle {
  version: typeof BUNDLE_FORMAT_VERSION | typeof LEGACY_BUNDLE_FORMAT_VERSION;
  file_type: "world_bundle";
  name: string;
  description: string;
  author?: string;
  exported_at: string;
  /**
   * Source campaign's game system. A new campaign made from the bundle plays it.
   * Required: `parseBundleFile` refuses a file without one.
   */
  game_system: GameSystemKey;
  /** Source campaign's mixed-characters setting; carried with `game_system` when a new campaign is created from the bundle. */
  allows_mixed_rulesets?: boolean;
  // Campaign-scoped
  npcs?: Row[];
  /** Links between the bundled things (#1084): NPC bonds, faction stances, places, holdings. Only a link with both
   *  ends in the bundle travels, and its audience is cleared. Absent from a bundle written before the World Web,
   *  which carried its ties in `npc_relationships`, `faction_locations`, `faction_items` and `faction_relations`. */
  world_links?: Row[];
  /** Pre-World-Web tie tables, read only to turn them into links (`legacyTiesToLinks`); never written. */
  npc_relationships?: Row[];
  /** Family links between the bundled NPCs (#1083). A bundle carries no party members' kin: a PC stays in its campaign. */
  kin_links?: Row[];
  locations?: Row[];
  store_items?: Row[];
  factions?: Row[];
  faction_npcs?: Row[];
  /** Pre-World-Web tie tables, read only by `legacyTiesToLinks`; never written. */
  faction_locations?: Row[];
  faction_items?: Row[];
  faction_relations?: Row[];
  quests?: Row[];
  quest_objectives?: Row[];
  quest_refs?: Row[];
  notes?: Row[];
  encounters?: Row[];
  calendar_events?: Row[];
  party_members?: Row[];
  character_classes?: Row[];
  /** The levels each character was given and what each spent one gave (#1298). Absent from a bundle written before levels were grants. */
  level_grants?: Row[];
  character_spells?: Row[];
  custom_classes?: Row[];
  custom_subclasses?: Row[];
  /** A deity's pantheon travels with it (#1119), so a bundled deity never names a pantheon the file lacks. */
  pantheons?: Row[];
  deities?: Row[];
  // User-library
  monsters?: Row[];
  items?: Row[];
  spells?: Row[];
  species?: Row[];
  /** The trait rows (kind species_trait) the bundled species list in their `features` maps, which carry the species' traits and what they do (#911 wave 3a). */
  species_traits?: Row[];
  scriptorium_documents?: Row[];
  /** The books' chapters (#1115). Absent from a bundle written before books had chapters, whose documents carry `content` instead. */
  scriptorium_chapters?: Row[];
  _meta: {
    entity_counts: Record<string, number>;
    app_version: string;
  };
}

export interface BundlePreview {
  name: string;
  description: string;
  exportedAt: string;
  entityCounts: Record<string, number>;
}

// ── Query helpers ────────────────────────────────────────────────────────────

async function qByIds(table: string, field: string, ids: string[]): Promise<Row[]> {
  if (ids.length === 0) return [];
  const { data, error } = await fromDynamicTable(table)
    .select("*")
    .in(field, ids);
  if (error) throw error;
  return (data ?? []) as Row[];
}

async function fetchByIds(table: string, ids: string[]): Promise<Row[]> {
  return qByIds(table, "id", ids);
}

// ── Entity picker composable ─────────────────────────────────────────────────

export function useEntityPickerItems(
  typeRef: Ref<BundleEntityKey | null>,
  campaignIdRef: Ref<string | null>,
) {
  return useQuery({
    queryKey: computed(() => ["bundle-picker", typeRef.value, campaignIdRef.value]),
    enabled: computed(() => typeRef.value !== null),
    queryFn: async (): Promise<PickerItem[]> => {
      if (!typeRef.value) return [];
      const def = BUNDLE_ENTITY_TYPES.find((t) => t.key === typeRef.value);
      if (!def) return [];

      const { nameField } = def;

      if (def.scope === "campaign") {
        if (!campaignIdRef.value) return [];
        const { data, error } = await fromDynamicTable(def.key)
          .select(`id, ${nameField}`)
          .eq("campaign_id", campaignIdRef.value)
          .order(nameField);
        if (error) throw error;
        return (data ?? []).map((row) => ({
          id: (row as Row).id as string,
          label: ((row as Row)[nameField] as string) ?? "(unnamed)",
        }));
      } else {
        // Library scope — RLS handles user filter
        const { data, error } = await fromDynamicTable(def.key)
          .select(`id, ${nameField}`)
          .order(nameField);
        if (error) throw error;
        return (data ?? []).map((row) => ({
          id: (row as Row).id as string,
          label: ((row as Row)[nameField] as string) ?? "(unnamed)",
        }));
      }
    },
  });
}

// ── Export ───────────────────────────────────────────────────────────────────

const CAMPAIGN_STRIP = ["user_id", "campaign_id", "created_at", "updated_at"];
// campaign_id goes too: a library row's scope is a fact about the exporter's
// campaigns, meaningless in the importer's account, and import rewrites it
// anyway. Shipping it only risks a stale uuid surviving into a future code
// path that trusts it.
const LIBRARY_STRIP = ["user_id", "campaign_id", "created_at", "updated_at"];

function stripCampaignRow(row: Row): Row {
  const copy = { ...row };
  for (const f of CAMPAIGN_STRIP) delete copy[f];
  // A row that holds an audience (#1292) leaves as `nobody`: the exporter's party does not exist in the importer's
  // account.
  if ("audience" in copy) {
    copy.audience = "nobody";
    copy.audience_members = [];
  }
  return copy;
}

/**
 * The links of `found` (a link is found once from each of its ends, so it can repeat) whose two ends both satisfy
 * `bundled`, once each and without the columns the importer owns: the generated `from_id` / `to_id`, the owner,
 * the campaign and the audience (the exporter's party does not exist in the importer's account).
 */
export function bundledLinks(found: Row[], bundled: (kind: LinkKind, id: string) => boolean): Row[] {
  const seen = new Set<string>();
  const links: Row[] = [];
  for (const link of found) {
    const id = link.id as string;
    if (seen.has(id)) continue;
    seen.add(id);
    const from = linkEnd(link, "from");
    const to = linkEnd(link, "to");
    if (!from || !to || !bundled(from.kind, from.id) || !bundled(to.kind, to.id)) continue;
    const copy = stripCampaignRow(link);
    delete copy.from_id;
    delete copy.to_id;
    links.push(copy);
  }
  return links;
}

/**
 * A bundle's links as rows for the importer's campaign: both ends remapped onto the rows this import created,
 * and a link whose end was not imported (its type left out of `imported`, or not in the file) dropped, since a
 * link cannot point outside its campaign. A bundle from before the World Web has its old tie tables turned into
 * links first. The audience is `nobody`: the exporter's party does not exist here.
 */
export function bundleLinkRows(bundle: GrimoireBundle, idMap: IdMap, imported: ReadonlySet<LinkKind>, campaignId: string, userId: string): Row[] {
  // `family` / `sibling` bonds are kin (written as kin links elsewhere), not world links.
  const legacy = splitLegacyKin(bundle.kin_links ?? [], bundle.npc_relationships ?? [], []);
  const links = [
    ...(bundle.world_links ?? []),
    ...legacyTiesToLinks({
      npc_relationships: legacy.bonds,
      faction_locations: bundle.faction_locations,
      faction_items: bundle.faction_items,
      faction_relations: bundle.faction_relations,
    }),
  ];
  const rows: Row[] = [];
  for (const link of links) {
    const ends = remapLinkEnds(link, (kind, id) => (imported.has(kind) ? idMap.get(id) ?? null : null));
    if (!ends) continue;
    rows.push({
      ...ends,
      id: idMap.get(link.id as string) ?? crypto.randomUUID(),
      campaign_id: campaignId,
      user_id: userId,
      type: link.type,
      note: link.note,
      told: link.told,
      audience: "nobody",
      audience_members: [],
      ai_provenance: link.ai_provenance,
    });
  }
  return rows;
}

function stripLibraryRow(row: Row): Row {
  const copy = { ...row };
  for (const f of LIBRARY_STRIP) delete copy[f];
  return copy;
}

/** Party members additionally drop owner_user_id — imported characters land
 *  unassigned (DM characters), and the source owner's UUID shouldn't leak. */
export function stripPartyMemberRow(row: Row): Row {
  const copy = stripCampaignRow(row);
  delete copy.owner_user_id;
  // What lasts on a character names the characters of this table that cast it: a bundle carries none of it.
  delete copy.active_effects;
  // A rest the DM called was called at this table.
  delete copy.rest_called;
  return copy;
}

export interface BuildBundleOptions {
  campaignId: string;
  name: string;
  description: string;
  author?: string;
  selection: Map<BundleEntityKey, string[]>;
}

export async function buildBundle(opts: BuildBundleOptions): Promise<GrimoireBundle> {
  const { campaignId, name, description, author, selection } = opts;
  const entityCounts: Record<string, number> = {};
  const bundle: Partial<GrimoireBundle> = {};

  const { data: sourceCampaign, error: campaignError } = await supabase
    .from("campaigns")
    .select("game_system, allows_mixed_rulesets")
    .eq("id", campaignId)
    .single();
  if (campaignError) throw new Error(`Failed to read source campaign: ${campaignError.message}`);
  const { game_system: sourceGameSystem, allows_mixed_rulesets: sourceAllowsMixed } = sourceCampaign as {
    game_system: GameSystemKey;
    allows_mixed_rulesets: boolean;
  };

  await Promise.all([

    // ── Campaign-scoped ──────────────────────────────────────────────────────

    selection.has("npcs") && (async () => {
      const ids = selection.get("npcs")!;
      const npcs = await fetchByIds("npcs", ids);
      bundle.npcs = npcs.map(stripCampaignRow);
      entityCounts.npcs = npcs.length;
      // Only links with both ends in the selection travel: the other end would have no row to point at.
      const inSelection = new Set(ids);
      const kin = [
        ...(await qByIds("kin_links", "from_npc_id", ids)),
        ...(await qByIds("kin_links", "to_npc_id", ids)),
      ];
      const seen = new Set<string>();
      bundle.kin_links = kin
        .filter((l) => {
          if (seen.has(l.id as string)) return false;
          seen.add(l.id as string);
          return inSelection.has(l.from_npc_id as string) && inSelection.has(l.to_npc_id as string);
        })
        .map(stripCampaignRow);
    })(),

    selection.has("locations") && (async () => {
      const ids = selection.get("locations")!;
      const locs = await fetchByIds("locations", ids);
      bundle.locations = locs.map(stripCampaignRow);
      entityCounts.locations = locs.length;
      bundle.store_items = (await qByIds("store_items", "location_id", ids)).map(stripCampaignRow);
    })(),

    selection.has("factions") && (async () => {
      const ids = selection.get("factions")!;
      const factions = await fetchByIds("factions", ids);
      bundle.factions = factions.map(stripCampaignRow);
      entityCounts.factions = factions.length;
      bundle.faction_npcs = (await qByIds("faction_npcs", "faction_id", ids)).map(stripCampaignRow);
    })(),

    selection.has("quests") && (async () => {
      const ids = selection.get("quests")!;
      const quests = await fetchByIds("quests", ids);
      bundle.quests = quests.map(stripCampaignRow);
      entityCounts.quests = quests.length;
      const [objs, refs] = await Promise.all([
        qByIds("quest_objectives", "quest_id", ids),
        qByIds("quest_refs", "quest_id", ids),
      ]);
      bundle.quest_objectives = objs.map(stripCampaignRow);
      bundle.quest_refs = refs.map(stripCampaignRow);
    })(),

    selection.has("notes") && (async () => {
      const ids = selection.get("notes")!;
      const notes = await fetchByIds("notes", ids);
      bundle.notes = notes.map(stripCampaignRow);
      entityCounts.notes = notes.length;
    })(),

    selection.has("encounters") && (async () => {
      const ids = selection.get("encounters")!;
      const encounters = await fetchByIds("encounters", ids);
      bundle.encounters = encounters.map(stripCampaignRow);
      entityCounts.encounters = encounters.length;
    })(),

    selection.has("party_members") && (async () => {
      const ids = selection.get("party_members")!;
      const members = await fetchByIds("party_members", ids);
      bundle.party_members = members.map(stripPartyMemberRow);
      entityCounts.party_members = members.length;
      const [classes, charSpells, levelGrants] = await Promise.all([
        qByIds("character_classes", "party_member_id", ids),
        qByIds("character_spells", "party_member_id", ids),
        qByIds("level_grants", "party_member_id", ids),
      ]);
      bundle.character_classes = classes.map(stripLibraryRow);
      bundle.level_grants = levelGrants.map(exportedLevelGrant);
      bundle.character_spells = charSpells.map(stripLibraryRow);
    })(),

    selection.has("custom_classes") && (async () => {
      const ids = selection.get("custom_classes")!;
      const classes = await fetchByIds("custom_classes", ids);
      bundle.custom_classes = classes.map(stripCampaignRow);
      entityCounts.custom_classes = classes.length;
    })(),

    selection.has("custom_subclasses") && (async () => {
      const ids = selection.get("custom_subclasses")!;
      const subs = await fetchByIds("custom_subclasses", ids);
      bundle.custom_subclasses = subs.map(stripCampaignRow);
      entityCounts.custom_subclasses = subs.length;
    })(),

    selection.has("pantheons") && (async () => {
      bundle.pantheons = (await fetchByIds("pantheons", selection.get("pantheons")!)).map(stripCampaignRow);
    })(),

    selection.has("deities") && (async () => {
      bundle.deities = (await fetchByIds("deities", selection.get("deities")!)).map(stripCampaignRow);
    })(),

    selection.has("calendar_events") && (async () => {
      const ids = selection.get("calendar_events")!;
      const events = await fetchByIds("calendar_events", ids);
      bundle.calendar_events = events.map(stripCampaignRow);
      entityCounts.calendar_events = events.length;
    })(),

    // ── User-library ─────────────────────────────────────────────────────────

    selection.has("monsters") && (async () => {
      const ids = selection.get("monsters")!;
      const monsters = await fetchByIds("monsters", ids);
      bundle.monsters = monsters.map(stripLibraryRow);
      entityCounts.monsters = monsters.length;
    })(),

    selection.has("items") && (async () => {
      const ids = selection.get("items")!;
      const items = await fetchByIds("items", ids);
      bundle.items = items.map(stripLibraryRow);
      entityCounts.items = items.length;
    })(),

    selection.has("spells") && (async () => {
      const ids = selection.get("spells")!;
      const spells = await fetchByIds("spells", ids);
      bundle.spells = spells.map(stripLibraryRow);
      entityCounts.spells = spells.length;
    })(),

    selection.has("species") && (async () => {
      const ids = selection.get("species")!;
      const species = await fetchByIds("species", ids);
      bundle.species = species.map(stripCampaignRow);
      entityCounts.species = species.length;
    })(),

    selection.has("scriptorium_documents") && (async () => {
      const ids = selection.get("scriptorium_documents")!;
      const docs = await fetchByIds("scriptorium_documents", ids);
      // Bundle rows lose `campaign_id`, and the exporter's party does not exist here: the audience leaves as nobody.
      bundle.scriptorium_documents = docs.map(stripLibraryRow).map(clearedDocumentAudience);
      entityCounts.scriptorium_documents = docs.length;
      bundle.scriptorium_chapters = (await qByIds("scriptorium_chapters", "document_id", ids))
        .map((chapter) => {
          const copy = { ...chapter };
          for (const column of CHAPTER_EXPORT_STRIP) delete copy[column];
          return copy;
        });
    })(),

  ].filter(Boolean));

  await carryDeities(bundle, entityCounts);

  // ── World links (#1084) ────────────────────────────────────────────────────
  // Only links with both ends in the bundle travel: the other end would have no row to point at.
  const bundled: Record<LinkKind, Set<string>> = {
    npc: new Set((bundle.npcs ?? []).map((row) => row.id as string)),
    party_member: new Set((bundle.party_members ?? []).map((row) => row.id as string)),
    faction: new Set((bundle.factions ?? []).map((row) => row.id as string)),
    location: new Set((bundle.locations ?? []).map((row) => row.id as string)),
    deity: new Set((bundle.deities ?? []).map((row) => row.id as string)),
    item: new Set((bundle.items ?? []).map((row) => row.id as string)),
    // A world bundle does not carry canon entries yet, so no canon link has both ends in it.
    canon: new Set<string>(),
  };
  const found: Row[] = [];
  for (const kind of Object.keys(bundled) as LinkKind[]) {
    if (kind === "canon") continue;
    const ids = [...bundled[kind]];
    found.push(...(await qByIds("world_links", `from_${kind}_id`, ids)), ...(await qByIds("world_links", `to_${kind}_id`, ids)));
  }
  bundle.world_links = bundledLinks(found, (kind, id) => bundled[kind].has(id));

  // ── Dependency safety net ──────────────────────────────────────────────────
  // Characters reference species, spells, and custom class definitions. Pull in
  // any not already bundled so imported characters keep their species, disguise,
  // class rules, and spell list.
  if (bundle.party_members?.length) {

    // ── Custom species ─────────────────────────────────────────────────────
    // Only bundle user-created (source === null) species — SRD/Open5e-imported
    // species are "freely available" and must not be redistributed.
    const speciesIds = new Set<string>();
    for (const pm of bundle.party_members) {
      if (pm.species_id) speciesIds.add(pm.species_id as string);
      if (pm.disguise_species_id) speciesIds.add(pm.disguise_species_id as string);
    }
    const haveSpecies = new Set((bundle.species ?? []).map((s) => s.id as string));
    const missingSpecies = [...speciesIds].filter((id) => !haveSpecies.has(id));
    if (missingSpecies.length) {
      const fetched = (await fetchByIds("species", missingSpecies))
        .filter((s) => s.source === null || s.source === undefined) // custom-only
        .map(stripCampaignRow);
      bundle.species = [...(bundle.species ?? []), ...fetched];
    }

    // ── Custom spells ──────────────────────────────────────────────────────
    // Resolve shared IDs from their table; provider keys are opaque and have no
    // required prefix. Only UUID-backed custom spell rows travel in bundles.
    const referencedSpellIds = new Set<string>();
    for (const cs of bundle.character_spells ?? []) {
      const sid = cs.spell_id as string | null;
      if (sid) referencedSpellIds.add(sid);
    }
    const referenced = [...referencedSpellIds];
    const { data: sharedSpellRows, error: sharedSpellError } = referenced.length
      ? await supabase.from("library_spells").select("id").in("id", referenced)
      : { data: [], error: null };
    if (sharedSpellError) throw sharedSpellError;
    const sharedSpellIds = new Set((sharedSpellRows ?? []).map((row) => row.id));
    const spellIds = referenced.filter((id) => !sharedSpellIds.has(id) && isUuid(id));
    const haveSpells = new Set((bundle.spells ?? []).map((s) => s.id as string));
    const missingSpells = spellIds.filter((id) => !haveSpells.has(id));
    if (missingSpells.length) {
      const fetched = (await fetchByIds("spells", missingSpells)).map(stripLibraryRow);
      bundle.spells = [...(bundle.spells ?? []), ...fetched];
    }

    // ── Custom class definitions ───────────────────────────────────────────
    // Carry exactly the definitions the exported characters are pinned to, by
    // id: a pin may name a campaign-less (general) homebrew class that no
    // campaign-scoped query would find, and an import cannot remap a pin whose
    // definition is not in the file.
    const wantedClassIds = new Set<string>();
    const wantedSubclassIds = new Set<string>();
    for (const cc of bundle.character_classes ?? []) {
      if (cc.class_definition_kind === "custom" && typeof cc.class_definition_id === "string") {
        wantedClassIds.add(cc.class_definition_id);
      }
      if (typeof cc.subclass_definition_id === "string") wantedSubclassIds.add(cc.subclass_definition_id);
    }
    const carried = async (key: "custom_classes" | "custom_subclasses", wanted: Set<string>) => {
      const have = new Set((bundle[key] ?? []).map((r) => r.id as string));
      const missing = [...wanted].filter((id) => !have.has(id));
      if (missing.length === 0) return;
      const fetched = await fetchByIds(key, missing);
      if (fetched.length < missing.length) {
        throw new Error(
          "A character in this export plays a homebrew class or subclass you cannot see, so it cannot be exported. Approve it for your table first (that copies it into your table's content), or leave that character out.",
        );
      }
      bundle[key] = [...(bundle[key] ?? []), ...fetched.map(stripCampaignRow)];
    };
    await carried("custom_classes", wantedClassIds);
    await carried("custom_subclasses", wantedSubclassIds);

    entityCounts.species = bundle.species?.length ?? 0;
    entityCounts.spells = bundle.spells?.length ?? 0;
    entityCounts.custom_classes = bundle.custom_classes?.length ?? 0;
    entityCounts.custom_subclasses = bundle.custom_subclasses?.length ?? 0;
  }

  // A species is its trait rows: the ones its maps list travel with it, or the species would arrive with traits it cannot read.
  if (bundle.species?.length) {
    const traitIds = bundle.species.flatMap((sp) => speciesTraitIds(sp as unknown as Pick<Species, "features" | "subraces">));
    bundle.species_traits = (await fetchByIds("class_features", [...new Set(traitIds)])).map(stripCampaignRow);
    // And the homebrew spells those traits give; a library spell is everybody's already.
    const have = new Set((bundle.spells ?? []).map((spell) => spell.id as string));
    const given = [...new Set(bundle.species_traits.flatMap(traitSpellIds))].filter((id) => isUuid(id) && !have.has(id));
    if (given.length) bundle.spells = [...(bundle.spells ?? []), ...(await fetchByIds("spells", given)).map(stripLibraryRow)];
  }

  return {
    version: BUNDLE_FORMAT_VERSION,
    file_type: "world_bundle",
    name,
    description,
    ...(author ? { author } : {}),
    exported_at: new Date().toISOString(),
    game_system: sourceGameSystem,
    allows_mixed_rulesets: sourceAllowsMixed,
    ...bundle,
    _meta: { entity_counts: entityCounts, app_version: "1.0.0" },
  };
}

/**
 * A campaign's faith travels whole (#1119): the deity a bundled character worships comes along, as a species
 * does, and so does the pantheon of every bundled deity. A row the exporter cannot read is left out; on import
 * the character's `deity_id` then resolves to nothing rather than to the exporter's row.
 */
async function carryDeities(bundle: Partial<GrimoireBundle>, entityCounts: Record<string, number>): Promise<void> {
  const missing = (rows: Row[] | undefined, wanted: Iterable<unknown>) => {
    const have = new Set((rows ?? []).map((r) => r.id as string));
    return [...new Set([...wanted].filter((id): id is string => typeof id === "string"))].filter((id) => !have.has(id));
  };
  const deityIds = missing(bundle.deities, (bundle.party_members ?? []).map((pm) => pm.deity_id));
  if (deityIds.length) {
    bundle.deities = [...(bundle.deities ?? []), ...(await fetchByIds("deities", deityIds)).map(stripCampaignRow)];
  }
  const pantheonIds = missing(bundle.pantheons, (bundle.deities ?? []).map((d) => d.pantheon_id));
  if (pantheonIds.length) {
    bundle.pantheons = [...(bundle.pantheons ?? []), ...(await fetchByIds("pantheons", pantheonIds)).map(stripCampaignRow)];
  }
  if (bundle.pantheons) entityCounts.pantheons = bundle.pantheons.length;
  if (bundle.deities) entityCounts.deities = bundle.deities.length;
}

async function compress(data: string): Promise<Blob> {
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(stream).blob();
}

async function decompress(blob: Blob): Promise<string> {
  const stream = blob.stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}

async function downloadBundle(bundle: GrimoireBundle): Promise<void> {
  const slug = bundle.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") || "bundle";
  const blob = await compress(JSON.stringify(bundle));
  downloadBlob(blob, `${slug}.grimoire`);
}

// ── Import ───────────────────────────────────────────────────────────────────

export function buildIdMap(bundle: GrimoireBundle): IdMap {
  return buildIdMapFromArrays([
    bundle.npcs, bundle.kin_links, bundle.world_links,
    bundle.locations, bundle.store_items,
    bundle.factions, bundle.faction_npcs,
    bundle.quests, bundle.quest_objectives, bundle.quest_refs,
    bundle.notes, bundle.encounters, bundle.calendar_events,
    bundle.party_members, bundle.character_classes, bundle.character_spells,
    bundle.custom_classes, bundle.custom_subclasses,
    bundle.pantheons, bundle.deities,
    bundle.monsters, bundle.items, bundle.spells, bundle.species, bundle.species_traits,
    bundle.scriptorium_documents, bundle.scriptorium_chapters,
  ]);
}

// ── Character-import remappers ───────────────────────────────────────────────
// Pure row transforms (no DB) so the export → import round-trip is unit-testable.

export interface ImportRemapCtx {
  idMap: IdMap;
  campaignId: string;
  userId: string;
}

/**
 * Fresh id, importing user, importing campaign — for the user-library rows
 * (species, spells, monsters, items) that carry a nullable `campaign_id`.
 *
 * The campaign is REWRITTEN rather than carried. A bundle's `campaign_id`
 * names a campaign in the exporter's account, which does not exist in the
 * importer's: kept, a monster's would violate its FK and fail the whole import
 * (#597), and an item's — no FK there — would import fine and then never show
 * up anywhere, because its scope matches none of this DM's campaigns.
 */
function remapLibraryRowForImport(row: Row, ctx: ImportRemapCtx): Row {
  return {
    ...row,
    id: freshId(row.id, ctx.idMap),
    campaign_id: ctx.campaignId,
    user_id: ctx.userId,
  };
}

/**
 * A species row, remapped like the other library rows. A bundle written before
 * #983 still carries `species.notes`, the exporter's DM note, a column that no
 * longer exists: inserted as it is, it fails the whole import. Someone else's
 * DM note is not the importer's to keep, so it is dropped, not moved.
 */
export function remapSpeciesForImport(row: Row, ctx: ImportRemapCtx): Row {
  // (A bundle from before a species' traits were feature rows is upgraded at parse: `upgradeBundleSpecies`.)
  const { notes: _exportersDmNote, ...own } = row;
  const features = remapFeatureMap(own.features, ctx.idMap);
  const subraces = Array.isArray(own.subraces)
    ? (own.subraces as Row[]).map((sub) => ({ ...sub, features: remapFeatureMap(sub.features, ctx.idMap) }))
    : own.subraces;
  // The culture it names is a campaign roll table, which a bundle does not carry: a library culture stays, an account's own is cleared.
  const culture = "name_culture_id" in own ? { name_culture_id: restoredNameCulture(own.name_culture_id, ctx.idMap, false) } : {};
  return remapLibraryRowForImport(withWalkSpeedRow({ ...own, features, subraces, ...culture }), ctx);
}

/** A species' `features` map with each trait row's id replaced by the importer's own copy of it. */
function remapFeatureMap(map: unknown, idMap: IdMap): Record<string, string[]> {
  if (typeof map !== "object" || map === null || Array.isArray(map)) return {};
  return Object.fromEntries(
    Object.entries(map as Record<string, unknown>).map(([level, ids]) => [
      level,
      Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string").map((id) => idMap.get(id) ?? id) : [],
    ]),
  );
}

/**
 * A trait row of a bundled species, owned by the importer and scoped to the importing campaign like the species it belongs to. The
 * homebrew spells it gives are named by the importer's own copies of them.
 */
export function remapSpeciesTraitForImport(row: Row, ctx: ImportRemapCtx): Row {
  return remapLibraryRowForImport({ ...row, mechanics: withTraitSpells(row.mechanics, (id) => ctx.idMap.get(id) ?? id) }, ctx);
}

type TraitMechanics = { grants?: { spells?: unknown } } | null | undefined;

/** The spells a trait row gives (`mechanics.grants.spells`), by id. */
function traitSpellIds(row: Row): string[] {
  const spells = (row.mechanics as TraitMechanics)?.grants?.spells;
  return Array.isArray(spells) ? spells.map((entry) => (entry as Row | null)?.spell_id).filter((id): id is string => typeof id === "string") : [];
}

/** The mechanics with each given spell's id put through `rename`. */
function withTraitSpells(mechanics: unknown, rename: (id: string) => string): unknown {
  const grants = (mechanics as TraitMechanics)?.grants;
  if (!grants || !Array.isArray(grants.spells)) return mechanics;
  const spells = grants.spells.map((entry: unknown) => {
    const id = (entry as Row | null)?.spell_id;
    return typeof id === "string" ? { ...(entry as Row), spell_id: rename(id) } : entry;
  });
  return { ...(mechanics as Row), grants: { ...grants, spells } };
}

/**
 * A bundle exported before every species had to carry a walking speed may hold
 * one without, which the database now refuses (`species_walk_speed_present`).
 * Like any custom species it starts at 30 ft, for the DM to adjust.
 */
function withWalkSpeedRow(row: Row): Row {
  const speed = (row.speed && typeof row.speed === "object" ? row.speed : null) as SpeciesSpeed | null;
  const subraces = Array.isArray(row.subraces) ? (row.subraces as SpeciesSubrace[]) : null;
  const walking = withWalkSpeed({ speed }, subraces);
  return walking.speed === speed ? row : { ...row, speed: walking.speed };
}
export const remapSpellForImport = remapLibraryRowForImport;

/**
 * Imported characters land unassigned (DM characters): owner_user_id null.
 *
 * A character's own `ruleset` travels with it (it rides in the spread),
 * whatever the destination plays. It used to be dropped when the destination
 * would not admit it, and the database then stamped the destination's edition
 * on a character whose classes and spells were still the other's: a label that
 * lies, and one the Rules tab's mismatch list could not see. The importer is
 * the destination's DM, whom the database lets place a roster character as it
 * is (#943); it shows in that list and is converted from there.
 *
 * What lasts on a character (`active_effects`, #911 wave 10) is dropped: it names characters of the table it was written at.
 * `class` and `subclass` are dropped: a bundle written before those columns left
 * `party_members` still carries them, and the insert would be refused. A
 * character's classes are its `character_classes` rows, and its levels (a bundle written before `level`, `unspent_levels` and
 * `level_choices` left the table carries them) are restored as grants from the bundle's own rows (`legacyLevelGrants`). A bundle written before slots were derived carries
 * the stored `spell_slots` list, whose spent slots move to `spell_slots_used` (`legacySpellSlots`), and the stored `class_resources`,
 * whose spent uses move to `resources_used` (`legacyResources`).
 */
export function remapPartyMemberForImport(pm: Row, ctx: ImportRemapCtx): Row {
  const { class: _class, subclass: _subclass, level: _level, unspent_levels: _unspent, level_choices: _choices, active_effects: _lasting, rest_called: _called, ...own } = upgradePartyMemberResources(upgradePartyMemberSpellSlots(pm));
  return {
    ...own,
    id: freshId(pm.id, ctx.idMap),
    campaign_id: ctx.campaignId,
    user_id: ctx.userId,
    owner_user_id: null,
    species_id: rCamp(pm.species_id, ctx.idMap),
    disguise_species_id: rCamp(pm.disguise_species_id, ctx.idMap),
    current_location_id: rCamp(pm.current_location_id, ctx.idMap),
    // The deity a character worships is carried with it, so it resolves to the imported row, or to nothing.
    deity_id: rCamp(pm.deity_id, ctx.idMap),
  };
}

/** Pantheons and deities are campaign rows: fresh id, the importer's campaign, an audience of `nobody`. */
export function remapPantheonForImport(row: Row, ctx: ImportRemapCtx): Row {
  return { ...clearedAudience(row), id: freshId(row.id, ctx.idMap), campaign_id: ctx.campaignId, user_id: ctx.userId };
}

export function remapDeityForImport(row: Row, ctx: ImportRemapCtx): Row {
  return { ...remapPantheonForImport(row, ctx), pantheon_id: rCamp(row.pantheon_id, ctx.idMap) };
}

export function remapCharacterClassForImport(cc: Row, ctx: ImportRemapCtx): Row {
  return {
    ...cc,
    id: freshId(cc.id, ctx.idMap),
    party_member_id: rCamp(cc.party_member_id, ctx.idMap),
    // A custom pin is remapped to the imported definition; a system pin is a
    // shared row and travels unchanged.
    class_definition_id: cc.class_definition_kind === "custom"
      ? rCamp(cc.class_definition_id, ctx.idMap)
      : cc.class_definition_id,
    subclass_definition_id: rCamp(cc.subclass_definition_id, ctx.idMap),
  };
}

export function remapCharacterSpellForImport(cs: Row, ctx: ImportRemapCtx): Row {
  return {
    ...cs,
    id: freshId(cs.id, ctx.idMap),
    party_member_id: rCamp(cs.party_member_id, ctx.idMap),
    source_class_id: rCamp(cs.source_class_id, ctx.idMap),
    // spell_id is text — remap custom-spell UUIDs, preserve global `srd_*` slugs
    spell_id: rLib(cs.spell_id, ctx.idMap),
  };
}

export function remapCustomClassForImport(cc: Row, ctx: ImportRemapCtx): Row {
  return {
    ...cc,
    id: freshId(cc.id, ctx.idMap),
    campaign_id: ctx.campaignId,
    user_id: ctx.userId,
  };
}

/** custom_subclasses uses class_name text (no UUID FK to custom_classes). */
export function remapCustomSubclassForImport(cs: Row, ctx: ImportRemapCtx): Row {
  return {
    ...cs,
    id: freshId(cs.id, ctx.idMap),
    campaign_id: ctx.campaignId,
    user_id: ctx.userId,
  };
}

/**
 * Books are library-scope rows (no campaign_id rewrite, see LIBRARY_STRIP
 * above), and each travels with its chapters. Every row gets a new id, a
 * page-anchored picture follows its chapter to the new id, and the audience is
 * cleared: the exporter's party does not exist here. A document from a file
 * written before chapters existed still carries `content` and becomes one
 * chapter (bookTransfer.ts).
 */
export function remapScriptoriumBooksForImport(
  bundle: Pick<GrimoireBundle, "scriptorium_documents" | "scriptorium_chapters">,
  idMap: IdMap,
  userId: string,
): { documents: Row[]; chapters: Row[] } {
  const { documents, chapters } = remapBooksForImport({
    documents: bundle.scriptorium_documents ?? [],
    chapters: bundle.scriptorium_chapters,
    idMap,
  });
  return {
    documents: documents.map((doc) => ({
      // Cleared again here for bundles exported before the export did it; an older file's text `audience` becomes
      // `drawn_for` (clearedDocumentAudience).
      ...clearedDocumentAudience(doc),
      user_id: userId,
    })),
    chapters,
  };
}

async function batchInsert(table: string, rows: Row[]): Promise<void> {
  if (rows.length === 0) return;
  const BATCH = 100;
  const current = await onlyExistingColumns(table, rows);
  for (let i = 0; i < current.length; i += BATCH) {
    const { error } = await fromDynamicTable(table)
      .insert(current.slice(i, i + BATCH));
    if (error) throw new Error(`Insert into ${table} failed: ${error.message}`);
  }
}

export interface ImportBundleOptions {
  bundle: GrimoireBundle;
  includeTypes: Set<BundleEntityKey>;
  /** null → create a new campaign */
  campaignId: string | null;
  newCampaignName?: string;
}

export interface ImportResult {
  newCampaign: Campaign | null;
}

export async function executeImport(opts: ImportBundleOptions): Promise<ImportResult> {
  const { bundle, includeTypes } = opts;
  const user = getCurrentUser();
  if (!user) throw new Error("Not authenticated");
  const userId = user.id;
  const idMap = buildIdMap(bundle);

  let campaignId = opts.campaignId;
  let newCampaign: Campaign | null = null;

  if (campaignId === null) {
    if (!opts.newCampaignName?.trim()) throw new Error("Campaign name is required");
    const { data, error } = await supabase
      .from("campaigns")
      .insert({
        name: opts.newCampaignName.trim(),
        user_id: userId,
        game_system: bundle.game_system,
        // The bundle carries no coins; the new campaign starts with its system's,
        // as the New Campaign form does, not the column's 5e default.
        currency: defaultCurrencyFor(bundle.game_system),
        ...(bundle.allows_mixed_rulesets !== undefined ? { allows_mixed_rulesets: bundle.allows_mixed_rulesets } : {}),
      })
      .select()
      .single();
    if (error) throw new Error(`Campaign creation failed: ${error.message}`);
    newCampaign = data as Campaign;
    campaignId = newCampaign.id;
  }

  const ctx: ImportRemapCtx = { idMap, campaignId, userId };

  // ── Campaign-scoped entities ──────────────────────────────────────────────

  if (includeTypes.has("locations") && bundle.locations?.length) {
    const sorted = sortByHierarchy(bundle.locations, "parent_id");
    await batchInsert("locations", sorted.map((loc) => ({
      ...clearedAudience(loc),
      id: idMap.get(loc.id as string) ?? crypto.randomUUID(),
      campaign_id: campaignId,
      user_id: userId,
      parent_id: rCamp(loc.parent_id, idMap),
      npc_owner_id: rCamp(loc.npc_owner_id, idMap),
      name_culture_id: restoredNameCulture(loc.name_culture_id, idMap, false),
      map_pins: [],
      // The recipe's pins link to the exporter's places, as the map pins above do.
      map_recipe: importableRecipe(loc.map_recipe, () => null),
    })));
    if (bundle.store_items?.length) {
      await batchInsert("store_items", bundle.store_items.map((si) => ({
        ...si,
        id: idMap.get(si.id as string) ?? crypto.randomUUID(),
        user_id: userId,
        location_id: rCamp(si.location_id, idMap),
        // library_item_id and base_library_item_id kept as-is via the spread
        // (#819, #1359) — they name shared content by a stable id every
        // account resolves the same way, unlike item_id's importer-owned uuid.
      })));
    }
  }

  // Spells before the species whose traits give them and the characters that know them, so a trait finds its spell. Imported whenever
  // characters import, even if not explicitly toggled; a species on its own brings the ones its traits give (below). campaign_id
  // rescopes them to this campaign.
  const spellsImported = includeTypes.has("spells") || includeTypes.has("party_members");
  if (bundle.spells?.length && spellsImported) {
    await batchInsert("spells", bundle.spells.map((sp) => remapSpellForImport(sp, ctx)));
  }

  // Species before party_members (species_id / disguise_species_id FKs).
  // Imported whenever characters import, even if not explicitly toggled.
  // Match-by-name: if the importer already has a species with the same name,
  // reuse that id (avoids duplicate species on repeat imports of the same bundle).
  if (bundle.species?.length && (includeTypes.has("species") || includeTypes.has("party_members"))) {
    const { data: existingSpeciesData, error: speciesError } = await supabase
      .from("species")
      .select("id, name")
      .eq("user_id", userId);
    if (speciesError) throw new Error(`Reading existing species failed: ${speciesError.message}`);
    const existingByName = new Map((existingSpeciesData ?? []).map((s) => [s.name, s.id]));
    const speciesToInsert: Row[] = [];
    const speciesInserted = new Set<string>();
    for (const sp of bundle.species) {
      const existingId = existingByName.get(sp.name as string);
      if (existingId) {
        // Remap old bundle id → existing importer id so party-member FKs resolve.
        idMap.set(sp.id as string, existingId);
      } else {
        speciesToInsert.push(remapSpeciesForImport(sp, ctx));
        for (const id of speciesTraitIds(sp as unknown as Pick<Species, "features" | "subraces">)) speciesInserted.add(id);
      }
    }
    // The trait rows of the species that arrive, before the species that list them; a species the importer already had keeps its own.
    const traitsToInsert = (bundle.species_traits ?? []).filter((row) => speciesInserted.has(row.id as string));
    const given = new Set(traitsToInsert.flatMap(traitSpellIds));
    const spellsOfTraits = spellsImported ? [] : (bundle.spells ?? []).filter((sp) => given.has(sp.id as string));
    if (spellsOfTraits.length) await batchInsert("spells", spellsOfTraits.map((sp) => remapSpellForImport(sp, ctx)));
    if (traitsToInsert.length) await batchInsert("class_features", traitsToInsert.map((row) => remapSpeciesTraitForImport(row, ctx)));
    if (speciesToInsert.length) await batchInsert("species", speciesToInsert);
  }

  // Custom class definitions before party_members (name-linked, not UUID FK,
  // but imported first so the class rules exist when characters land).
  // Imported whenever characters import, even if not explicitly toggled.
  if (bundle.custom_classes?.length &&
      (includeTypes.has("custom_classes") || includeTypes.has("party_members"))) {
    await batchInsert(
      "custom_classes",
      bundle.custom_classes.map((cc) => remapCustomClassForImport(cc, ctx)),
    );
  }
  if (bundle.custom_subclasses?.length &&
      (includeTypes.has("custom_subclasses") || includeTypes.has("party_members"))) {
    await batchInsert(
      "custom_subclasses",
      bundle.custom_subclasses.map((cs) => remapCustomSubclassForImport(cs, ctx)),
    );
  }

  // Deities before party_members (deity_id FK), pantheons before deities (pantheon_id FK). Like species, the
  // faith imports whenever characters do, and a deity's pantheon whenever the deity does: the bundle only
  // carries a pantheon a deity names or the exporter chose, and leaving it behind would cut the deity loose.
  const deitiesImported = !!bundle.deities?.length && (includeTypes.has("deities") || includeTypes.has("party_members"));
  if (bundle.pantheons?.length && (includeTypes.has("pantheons") || deitiesImported)) {
    await batchInsert("pantheons", bundle.pantheons.map((p) => remapPantheonForImport(p, ctx)));
  }
  if (deitiesImported) {
    await batchInsert("deities", bundle.deities!.map((d) => remapDeityForImport(d, ctx)));
  }

  if (includeTypes.has("party_members") && bundle.party_members?.length) {
    await batchInsert(
      "party_members",
      bundle.party_members.map((pm) => remapPartyMemberForImport(pm, ctx)),
    );
    // Their own levels in place of the ones arrival gave them (the first, and the table's), before the class rows: arrival levels and class
    // rows together would pass level 20 and the class rows would be refused.
    await restoreLevelGrants(
      levelGrantsOfFile({ members: bundle.party_members, classRows: bundle.character_classes ?? [], levelGrants: bundle.level_grants }),
      ctx.idMap,
    );
    if (bundle.character_classes?.length) {
      await batchInsert(
        "character_classes",
        bundle.character_classes.map((cc) => remapCharacterClassForImport(cc, ctx)),
      );
    }
    if (bundle.character_spells?.length) {
      const referenced = [...new Set(bundle.character_spells
        .map((row) => row.spell_id as string | null)
        .filter((id): id is string => !!id))];
      const { data: sharedRows, error: sharedError } = referenced.length
        ? await supabase.from("library_spells").select("id").in("id", referenced)
        : { data: [], error: null };
      if (sharedError) throw sharedError;
      const sharedIds = new Set((sharedRows ?? []).map((row) => row.id));
      // Keep globally resolvable shared records and bundled custom records;
      // discard orphaned references without guessing their kind from the ID.
      const spellsToInsert = bundle.character_spells
        .filter((cs) => {
          const sid = cs.spell_id as string | null;
          if (!sid) return false;
          return sharedIds.has(sid) || ctx.idMap.has(sid);
        })
        .map((cs) => remapCharacterSpellForImport(cs, ctx));
      await batchInsert("character_spells", await settleTraitSpells(spellsToInsert));
    }
  }

  if (includeTypes.has("npcs") && bundle.npcs?.length) {
    await batchInsert("npcs", bundle.npcs.map((npc) => ({
      ...clearedAudience(npc),
      id: idMap.get(npc.id as string) ?? crypto.randomUUID(),
      campaign_id: campaignId,
      user_id: userId,
      location_id: rCamp(npc.location_id, idMap),
      linked_monster_id: rLib(npc.linked_monster_id, idMap),
    })));
    // A bundle from before family trees keeps kin as `family` / `sibling` bonds, which are kin now.
    const legacy = splitLegacyKin(bundle.kin_links ?? [], bundle.npc_relationships ?? [], []);
    const kinRows = legacy.kin
      .map((link) => ({
        ...link,
        id: idMap.get(link.id as string) ?? (link.id as string),
        campaign_id: campaignId,
        user_id: userId,
        from_npc_id: rCamp(link.from_npc_id, idMap),
        to_npc_id: rCamp(link.to_npc_id, idMap),
      }))
      .filter((link) => link.from_npc_id !== null && link.to_npc_id !== null);
    if (kinRows.length) await batchInsert("kin_links", kinRows);
  }

  if (includeTypes.has("factions") && bundle.factions?.length) {
    await batchInsert("factions", bundle.factions.map((f) => ({
      ...clearedAudience(f),
      id: idMap.get(f.id as string) ?? crypto.randomUUID(),
      campaign_id: campaignId,
      user_id: userId,
      name_culture_id: restoredNameCulture(f.name_culture_id, idMap, false),
    })));
    if (bundle.faction_npcs?.length) {
      await batchInsert("faction_npcs", bundle.faction_npcs.map((fn) => ({
        ...clearedAudience(fn), id: idMap.get(fn.id as string) ?? crypto.randomUUID(), user_id: userId,
        faction_id: rCamp(fn.faction_id, idMap), npc_id: rCamp(fn.npc_id, idMap),
      })));
    }
  }

  if (includeTypes.has("quests") && bundle.quests?.length) {
    const sorted = sortByHierarchy(bundle.quests, "parent_quest_id");
    const questRows = sorted.map((q) => {
      // A bundle carries no version field, so every one has to be treated as
      // possibly older than the schema. This stripped only #793's two keys and
      // never picked up #799's ten, so any bundle holding a quest with reward
      // columns failed the whole insert. The list is shared now — see
      // `retiredQuestColumns`.
      const quest = stripRetiredQuestColumns(q);
      return {
        ...quest,
        id: idMap.get(q.id as string) ?? crypto.randomUUID(),
        campaign_id: campaignId,
        user_id: userId,
        parent_quest_id: rCamp(q.parent_quest_id, idMap),
        giver_npc_id: rCamp(q.giver_npc_id, idMap),
        location_id: rCamp(q.location_id, idMap),
      };
    });
    await batchInsert("quests", questRows);
    if (bundle.quest_objectives?.length) {
      await batchInsert("quest_objectives", bundle.quest_objectives.map((obj) => ({
        ...obj,
        id: idMap.get(obj.id as string) ?? crypto.randomUUID(),
        quest_id: rCamp(obj.quest_id, idMap),
      })));
    }
    // The vector reads the quest's objectives too (#599), so embed once they are in.
    queueEmbeddingsInBackground("quest", questRows.map((q) => q.id));
    if (bundle.quest_refs?.length) {
      await batchInsert("quest_refs", bundle.quest_refs.map((qr) => ({
        ...qr,
        id: idMap.get(qr.id as string) ?? crypto.randomUUID(),
        quest_id: rCamp(qr.quest_id, idMap),
        ref_id: ["npc", "location", "encounter"].includes(qr.ref_type as string)
          ? rCamp(qr.ref_id, idMap)
          : rLib(qr.ref_id, idMap),
      })));
    }
  }

  if (includeTypes.has("notes") && bundle.notes?.length) {
    await batchInsert("notes", bundle.notes.map((n) => ({
      ...clearedAudience(n),
      id: idMap.get(n.id as string) ?? crypto.randomUUID(),
      campaign_id: campaignId,
      user_id: userId,
      linked_calendar_event_id: rCamp(n.linked_calendar_event_id, idMap),
    })));
  }

  if (includeTypes.has("encounters") && bundle.encounters?.length) {
    await batchInsert("encounters", bundle.encounters.map((enc) => ({
      ...enc,
      id: idMap.get(enc.id as string) ?? crypto.randomUUID(),
      campaign_id: campaignId,
      user_id: userId,
      location_id: rCamp(enc.location_id, idMap),
      party_member_ids: [],
      companion_ids: [],
    })));
  }

  if (includeTypes.has("calendar_events") && bundle.calendar_events?.length) {
    await batchInsert("calendar_events", bundle.calendar_events.map((ev) => ({
      ...ev,
      id: idMap.get(ev.id as string) ?? crypto.randomUUID(),
      campaign_id: campaignId,
      user_id: userId,
      linked_quest_id: rCamp(ev.linked_quest_id, idMap),
      linked_encounter_id: rCamp(ev.linked_encounter_id, idMap),
      linked_location_id: rCamp(ev.linked_location_id, idMap),
      linked_note_id: rCamp(ev.linked_note_id, idMap),
      travel_party_member_ids: [],
    })));
  }

  // ── User-library entities ─────────────────────────────────────────────────

  if (includeTypes.has("monsters") && bundle.monsters?.length) {
    await batchInsert("monsters", bundle.monsters.map((m) => remapLibraryRowForImport(m, ctx)));
  }

  if (includeTypes.has("items") && bundle.items?.length) {
    await batchInsert("items", bundle.items.map((item) => remapLibraryRowForImport(upgradeItemCharges(upgradeItemRation(upgradeItemWornSlot(upgradeItemArmor(item)))), ctx)));
  }

  if (includeTypes.has("scriptorium_documents") && bundle.scriptorium_documents?.length) {
    const books = remapScriptoriumBooksForImport(bundle, idMap, userId);
    await batchInsert("scriptorium_documents", books.documents);
    await batchInsert("scriptorium_chapters", books.chapters);
  }

  // World links (#1084) go last: their ends are the NPCs, characters, factions, places and items above.
  const importedKinds = new Set<LinkKind>();
  for (const [kind, key] of [
    ["npc", "npcs"],
    ["party_member", "party_members"],
    ["faction", "factions"],
    ["location", "locations"],
    ["item", "items"],
  ] as const) {
    if (includeTypes.has(key)) importedKinds.add(kind);
  }
  if (deitiesImported) importedKinds.add("deity");
  await batchInsert("world_links", bundleLinkRows(bundle, idMap, importedKinds, campaignId, userId));

  return { newCampaign };
}

// ── Parse + preview ──────────────────────────────────────────────────────────

/**
 * A bundle is only read if it carries what the app writes today: the source
 * game system, each character's own edition, and a pinned definition on every class
 * row (an older file's edition is read as its system by `upgradeLegacyGameSystem`
 * first). There is no upgrade path for a file that lacks them. Guessing an edition
 * or a class would put a character in the wrong rules, and the database would
 * otherwise refuse the row mid-import with no hint which file was at fault.
 */
export function assertBundleCarriesCharacterEditions(bundle: GrimoireBundle): void {
  const outdated = "This file was exported by an older version of Grimoire and cannot be imported. Export it again from the campaign it came from.";
  if (!isGameSystemKey(bundle.game_system)) {
    throw new Error(`${outdated} (It does not record which game system the campaign plays.)`);
  }
  const unedited = (bundle.party_members ?? []).filter((pm) => pm.ruleset !== "2014" && pm.ruleset !== "2024");
  if (unedited.length > 0) {
    throw new Error(`${outdated} (${unedited.length} character(s) do not record their edition.)`);
  }
  const unpinned = (bundle.character_classes ?? []).filter(
    (cc) => typeof cc.class_definition_id !== "string" || (cc.class_definition_kind !== "system" && cc.class_definition_kind !== "custom"),
  );
  if (unpinned.length > 0) {
    throw new Error(`${outdated} (${unpinned.length} character class(es) are not linked to a class definition.)`);
  }
  const classless = membersLosingTheirClass(bundle.party_members ?? [], bundle.character_classes ?? []);
  if (classless.length > 0) {
    throw new Error(`${outdated} (${classless.join(", ")} name a class but have no class rows to import it from.)`);
  }
  // Every custom pin must point at a definition the file carries; otherwise the
  // import would fail half way once the pin is remapped to nothing.
  const classIds = new Set((bundle.custom_classes ?? []).map((c) => c.id));
  const subclassIds = new Set((bundle.custom_subclasses ?? []).map((c) => c.id));
  const dangling = (bundle.character_classes ?? []).filter(
    (cc) =>
      (cc.class_definition_kind === "custom" && !classIds.has(cc.class_definition_id)) ||
      (cc.subclass_definition_id != null && !subclassIds.has(cc.subclass_definition_id)),
  );
  if (dangling.length > 0) {
    throw new Error(
      `This file is incomplete: ${dangling.length} character class(es) point at a class or subclass the file does not carry. Export it again from the campaign it came from.`,
    );
  }
}

/** A version 2 bundle's characters and encounters hold the five fixed coins; they become coin maps, as a restore does. */
export function upgradeBundleCoins(bundle: GrimoireBundle): GrimoireBundle {
  if (bundle.version !== LEGACY_BUNDLE_FORMAT_VERSION) return bundle;
  return {
    ...bundle,
    version: BUNDLE_FORMAT_VERSION,
    ...(bundle.party_members && { party_members: bundle.party_members.map(upgradePartyMemberCoins) }),
    ...(bundle.encounters && { encounters: bundle.encounters.map(upgradeEncounterCoins) }),
  };
}

/**
 * A bundle exported before a species' traits were feature rows carries them as prose on the species. Each becomes a trait
 * row the bundle now carries beside its species, with its carry, natural armour and sense effects
 * (`src/lib/library/retiredSpeciesTraits.ts`), before the id map is built so the rows get the importer's own ids.
 */
export function upgradeBundleSpecies(bundle: GrimoireBundle): GrimoireBundle {
  if (!bundle.species?.some(isRetiredSpecies)) return bundle;
  const upgraded = upgradeRetiredSpecies(bundle.species, bundle.species_traits ?? []);
  return { ...bundle, species: upgraded.species, species_traits: [...(bundle.species_traits ?? []), ...upgraded.traits] };
}

export async function parseBundleFile(file: File): Promise<GrimoireBundle> {
  let text: string;
  try {
    text = await decompress(file);
  } catch {
    throw new Error("Could not read bundle file. Make sure you selected a valid .grimoire file.");
  }

  let json: GrimoireBundle;
  try {
    json = JSON.parse(text) as GrimoireBundle;
  } catch {
    throw new Error("Could not parse bundle file. Make sure you selected a valid .grimoire file.");
  }

  if ((json as { file_type?: string }).file_type === "backup") {
    throw new Error("That's a campaign backup. Use the backup import instead.");
  }
  if (json.file_type !== "world_bundle") {
    throw new Error("Unrecognised file type. Make sure you selected a .grimoire bundle file.");
  }
  if (json.version !== BUNDLE_FORMAT_VERSION && json.version !== LEGACY_BUNDLE_FORMAT_VERSION) {
    throw new Error(`Unsupported bundle version: ${json.version}. Export it again from the campaign it came from.`);
  }
  json = upgradeBundleSpecies(upgradeLegacyGameSystem(upgradeBundleCoins(json)));
  assertBundleCarriesCharacterEditions(json);
  const hasContent = [
    json.npcs, json.locations, json.factions, json.quests,
    json.notes, json.encounters, json.calendar_events, json.party_members,
    json.custom_classes, json.custom_subclasses, json.pantheons, json.deities,
    json.monsters, json.items, json.spells, json.species, json.scriptorium_documents,
  ].some((arr) => arr && arr.length > 0);
  if (!hasContent) {
    throw new Error("This bundle appears to be empty.");
  }
  return upgradeFoldedItems(json).then(upgradeLegacyInfusions);
}

// ── Composables ──────────────────────────────────────────────────────────────

export function useExportWorldBundle() {
  return useMutation({
    mutationFn: (opts: BuildBundleOptions) => buildBundle(opts).then(downloadBundle),
  });
}

export function useImportWorldBundle() {
  const bundle = ref<GrimoireBundle | null>(null);
  const parseError = ref<string | null>(null);
  const queryClient = useQueryClient();

  function reset() {
    bundle.value = null;
    parseError.value = null;
  }

  async function parseFile(file: File) {
    parseError.value = null;
    try {
      bundle.value = await parseBundleFile(file);
    } catch (err) {
      parseError.value = err instanceof Error ? err.message : "Unknown error";
      bundle.value = null;
    }
  }

  /**
   * Load a bundle embedded in a Grimoire-exported PDF (Phase E, #329). pdf-lib
   * is dynamically imported so it stays out of the main bundle until a PDF is
   * actually imported.
   */
  async function parsePdfFile(file: File) {
    parseError.value = null;
    try {
      const { extractBundleFromPdf } = await import("@/scriptorium/public/lib/campaignBundlePdf");
      const extracted = await extractBundleFromPdf(new Uint8Array(await file.arrayBuffer()));
      if (!extracted) {
        parseError.value = "This PDF doesn't contain Grimoire campaign data.";
        bundle.value = null;
        return;
      }
      bundle.value = extracted;
    } catch (err) {
      parseError.value = err instanceof Error ? err.message : "Unknown error";
      bundle.value = null;
    }
  }

  /** Dispatch on file type: a .pdf carries an embedded bundle; else a .grimoire. */
  async function parseAnyFile(file: File) {
    if (file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf") {
      await parsePdfFile(file);
    } else {
      await parseFile(file);
    }
  }

  const { mutateAsync, isPending } = useMutation({
    mutationFn: (opts: Omit<ImportBundleOptions, "bundle">) => {
      if (!bundle.value) throw new Error("No bundle loaded");
      return executeImport({ ...opts, bundle: bundle.value });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["npcs"] });
      queryClient.invalidateQueries({ queryKey: ["locations"] });
      queryClient.invalidateQueries({ queryKey: ["factions"] });
      queryClient.invalidateQueries({ queryKey: ["quests"] });
      queryClient.invalidateQueries({ queryKey: ["notes"] });
      queryClient.invalidateQueries({ queryKey: ["encounters"] });
      queryClient.invalidateQueries({ queryKey: ["calendar-events"] });
      queryClient.invalidateQueries({ queryKey: ["party"] });
      queryClient.invalidateQueries({ queryKey: ["custom_classes"] });
      queryClient.invalidateQueries({ queryKey: ["custom_subclasses"] });
      queryClient.invalidateQueries({ queryKey: ["pantheons"] });
      queryClient.invalidateQueries({ queryKey: ["deities"] });
      queryClient.invalidateQueries({ queryKey: ["monsters"] });
      queryClient.invalidateQueries({ queryKey: ["items"] });
      queryClient.invalidateQueries({ queryKey: ["spells"] });
      queryClient.invalidateQueries({ queryKey: ["species"] });
      queryClient.invalidateQueries({ queryKey: ["scriptorium"] });
    },
  });

  return {
    bundle,
    parseError,
    parseFile,
    parsePdfFile,
    parseAnyFile,
    executeImport: (opts: Omit<ImportBundleOptions, "bundle">) => mutateAsync(opts),
    isPending,
    reset,
  };
}
