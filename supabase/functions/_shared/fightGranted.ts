// What a fight reads to know the features its characters hold (#911): the class definitions, species, subrace and background each
// character's rows point at, and the feature rows those name. Shared by the roster a fight opens with (its Jack of All Trades, its
// Powerful Build) and by the player sheets the server adjudicates against (its AC, its d20 rolls), so both are worked out from the
// same features the table's browser reads (`grantedFeatures`). Every read is scoped to the campaign in the query, and a failed read is
// thrown, never turned into "nothing".

import type { SupabaseClient } from "@supabase/supabase-js";
import { isUuid } from "../../../src/lib/library/contentIdentity.ts";
import { levelsSpent } from "../../../src/lib/party/classLabel.ts";
import { featureIdsNeeded, grantedFeatures, type GrantedFeature } from "../../../src/rules/features/characterFeatures.ts";
import { backgroundInputOf, classInputsFor, speciesInputOf, type ClassRowRef, type FeatureMapDefinition } from "../../../src/rules/features/classEngine.ts";
import type { Background } from "../../../src/types/background.types.ts";
import type { ClassFeature } from "../../../src/types/feature.types.ts";
import type { PartyMember } from "../../../src/types/party.types.ts";
import type { Species } from "../../../src/types/species.types.ts";
import { campaignDmIds, customContentScope } from "./fightStatBlocks.ts";

/** What of a party member the features are read from: its classes' rows are separate, its species, background and own choices are here. */
export type GrantedMember = Pick<PartyMember, "id" | "species_id" | "subrace" | "background_id" | "class_choices" | "level_choices">;

/** A `character_classes` row as the loader reads it: enough to find its definitions. */
export interface GrantedClassRow extends ClassRowRef {
  party_member_id: string;
}

/**
 * What each member's classes, species, subrace and background grant: the definitions' feature maps and the feature rows
 * they name, read for these members only. A species' traits and a background's feature are feature rows like a class's, so
 * Powerful Build or a sense reaches the fight the same way a class feature does (#911 waves 3a and 3b).
 */
export async function loadGranted(
  admin: SupabaseClient,
  campaignId: string,
  party: readonly GrantedMember[],
  classRows: readonly GrantedClassRow[],
  species: readonly Pick<Species, "id" | "name" | "features" | "subraces">[],
  backgrounds: readonly Pick<Background, "id" | "name" | "features">[],
): Promise<Record<string, GrantedFeature[]>> {
  const scope = await customContentScope(admin, campaignId);
  const shared = `${scope},and(user_id.is.null,campaign_id.is.null)`;
  const systemIds = [...new Set(classRows.filter((c) => c.class_definition_kind === "system").flatMap((c) => c.class_definition_id ?? []))];
  const customIds = [...new Set(classRows.filter((c) => c.class_definition_kind === "custom").flatMap((c) => c.class_definition_id ?? []))];
  const subclassIds = [...new Set(classRows.flatMap((c) => c.subclass_definition_id ?? []))];
  const system: FeatureMapDefinition[] = [];
  const custom: FeatureMapDefinition[] = [];
  const subclasses: FeatureMapDefinition[] = [];
  if (systemIds.length > 0) {
    const { data, error } = await admin.from("system_classes").select("id, features").in("id", systemIds);
    if (error) throw new Error(`system_classes: ${error.message}`);
    system.push(...(data as FeatureMapDefinition[]));
  }
  if (customIds.length > 0) {
    const { data, error } = await admin.from("custom_classes").select("id, features").in("id", customIds).or(shared);
    if (error) throw new Error(`custom_classes: ${error.message}`);
    custom.push(...(data as FeatureMapDefinition[]));
  }
  if (subclassIds.length > 0) {
    const { data, error } = await admin.from("custom_subclasses").select("id, features").in("id", subclassIds).or(shared);
    if (error) throw new Error(`custom_subclasses: ${error.message}`);
    subclasses.push(...(data as FeatureMapDefinition[]));
  }
  const defs = { system, custom, subclasses };
  const inputsOf = (memberId: string) => classInputsFor(classRows.filter((c) => c.party_member_id === memberId), defs);
  const speciesOf = (m: GrantedMember) => speciesInputOf(species.find((s) => s.id === m.species_id), m.subrace);
  const backgroundOf = (m: GrantedMember) => backgroundInputOf(backgrounds.find((b) => b.id === m.background_id));
  const featureIds = [...new Set(party.flatMap((m) => featureIdsNeeded(inputsOf(m.id), m.class_choices, speciesOf(m), backgroundOf(m))))];
  const features: ClassFeature[] = [];
  if (featureIds.length > 0) {
    // Official features carry no owner; a custom one is read only when its campaign's author owns it, as the classes are.
    const { data, error } = await admin.from("class_features").select("*").in("id", featureIds).or(shared);
    if (error) throw new Error(`class_features: ${error.message}`);
    features.push(...(data as ClassFeature[]));
  }
  const featuresById = new Map(features.map((f) => [f.id, f]));
  const out: Record<string, GrantedFeature[]> = {};
  for (const m of party) {
    out[m.id] = grantedFeatures({
      classes: inputsOf(m.id),
      species: speciesOf(m),
      background: backgroundOf(m),
      featuresById,
      classChoices: m.class_choices,
      levelChoices: m.level_choices,
      characterLevel: levelsSpent(classRows.filter((c) => c.party_member_id === m.id)),
    });
  }
  return out;
}

export async function loadSpecies(admin: SupabaseClient, campaignId: string, ids: string[]): Promise<Species[]> {
  const found: Species[] = [];
  const libraryIds = ids.filter((id) => !isUuid(id));
  const customIds = ids.filter(isUuid);
  if (libraryIds.length > 0) {
    const { data, error } = await admin.from("library_species").select("*").in("id", libraryIds);
    if (error) throw new Error(`library_species: ${error.message}`);
    found.push(...(data as unknown as Species[]));
  }
  if (customIds.length > 0) {
    const { data, error } = await admin.from("species").select("*").in("id", customIds).or(await customContentScope(admin, campaignId));
    if (error) throw new Error(`species: ${error.message}`);
    found.push(...(data as Species[]));
  }
  return found;
}

/**
 * Backgrounds by id: library ids (text) from `library_backgrounds`, custom ids (uuid) from `backgrounds`. A custom background
 * belongs to its owner and has no campaign, so it is kept to those this campaign's Dungeon Masters own (an adopted copy is).
 */
export async function loadBackgrounds(admin: SupabaseClient, campaignId: string, ids: string[]): Promise<Pick<Background, "id" | "name" | "features">[]> {
  const found: Pick<Background, "id" | "name" | "features">[] = [];
  const libraryIds = ids.filter((id) => !isUuid(id));
  const customIds = ids.filter(isUuid);
  if (libraryIds.length > 0) {
    const { data, error } = await admin.from("library_backgrounds").select("id, name, features").in("id", libraryIds);
    if (error) throw new Error(`library_backgrounds: ${error.message}`);
    found.push(...(data as Pick<Background, "id" | "name" | "features">[]));
  }
  if (customIds.length > 0) {
    const dmIds = await campaignDmIds(admin, campaignId);
    const { data, error } = await admin.from("backgrounds").select("id, name, features").in("id", customIds).in("user_id", dmIds);
    if (error) throw new Error(`backgrounds: ${error.message}`);
    found.push(...(data as Pick<Background, "id" | "name" | "features">[]));
  }
  return found;
}
