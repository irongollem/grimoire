import type { EngineFeature, EngineSubject } from "../../systems/dnd5e/engine/subject.types.ts";
import type { OriginGrants } from "../../types/party.types.ts";
import type { SpeciesFeatureMap, SpeciesSubrace } from "../../types/species.types.ts";
import { isClassGrant, type GrantedBackgroundInput, type GrantedClassInput, type GrantedFeature, type GrantedSpeciesInput } from "./characterFeatures.ts";

/**
 * The bridge from a character's class rows to the rule engine (#911 wave 2b). A class's special abilities (Jack of
 * All Trades, Wild Shape) are effects on its feature rows, so what a character can do is read off the features its
 * classes grant, never off a class name or a flag on the definition. Pure and edge-importable: relative imports only.
 */

/** The part of a `character_classes` row that picks its definitions. */
export interface ClassRowRef {
  class_name: string;
  subclass_name: string | null;
  levels: number;
  class_definition_id: string | null;
  class_definition_kind: string | null;
  subclass_definition_id: string | null;
}

/** A definition's feature map: the feature ids it grants at each level (keyed by the level). */
export type FeatureMap = Record<string, string[]>;

/** The part of a class or subclass definition that grants features: its per-level id lists. */
export interface FeatureMapDefinition {
  id: string;
  features: FeatureMap;
}

/**
 * The part of a `character_classes` row that carries its definitions' feature maps. The database computes them
 * (`class_feature_map`, `subclass_feature_map`), so a reader needs no definition table, only the rows.
 */
export interface ClassRowFeatureMaps {
  class_name: string;
  subclass_name: string | null;
  levels: number;
  class_feature_map: FeatureMap | null;
  subclass_feature_map: FeatureMap | null;
}

export interface ClassDefinitionSet {
  system: readonly FeatureMapDefinition[];
  custom: readonly FeatureMapDefinition[];
  subclasses: readonly FeatureMapDefinition[];
}

/** Each class row with the feature maps of its definition and subclass; null where the definition has not loaded. */
export function classInputsFor(rows: readonly ClassRowRef[], defs: ClassDefinitionSet): GrantedClassInput[] {
  return rows.map((row) => {
    const pool = row.class_definition_kind === "custom" ? defs.custom : defs.system;
    const classDef = pool.find((d) => d.id === row.class_definition_id);
    const subclassDef = row.subclass_definition_id ? defs.subclasses.find((d) => d.id === row.subclass_definition_id) : undefined;
    return {
      className: row.class_name,
      subclassName: row.subclass_name,
      levels: row.levels,
      classMap: classDef ? classDef.features : null,
      subclassMap: subclassDef ? subclassDef.features : null,
    };
  });
}

/** The part of a species that grants features: its name, its map and its subraces' maps. */
export interface SpeciesFeatureSource {
  name: string;
  features: SpeciesFeatureMap | null;
  subraces: readonly Pick<SpeciesSubrace, "name" | "features">[] | null;
}

/**
 * The grantor input for a character's species and chosen subrace; null for no species. A subrace the species does not
 * list (a name left over from a species the character changed) grants nothing.
 */
export function speciesInputOf(
  species: SpeciesFeatureSource | null | undefined,
  subraceName: string | null | undefined,
): GrantedSpeciesInput | null {
  if (!species) return null;
  const subrace = subraceName ? species.subraces?.find((s) => s.name === subraceName) : undefined;
  return {
    speciesName: species.name,
    subraceName: subrace ? subrace.name : null,
    speciesMap: species.features,
    subraceMap: subrace ? subrace.features ?? null : null,
  };
}

/** The grantor input for a character's background; null for no background. */
export function backgroundInputOf(
  background: { name: string; features: Record<string, string[]> | null } | null | undefined,
): GrantedBackgroundInput | null {
  return background ? { backgroundName: background.name, map: background.features } : null;
}

/** Each class row with the feature maps the database computed onto it; no definition is read. */
export function classInputsFromRows(rows: readonly ClassRowFeatureMaps[]): GrantedClassInput[] {
  return rows.map((row) => ({
    className: row.class_name,
    subclassName: row.subclass_name,
    levels: row.levels,
    classMap: row.class_feature_map ?? null,
    subclassMap: row.subclass_feature_map ?? null,
  }));
}

/** What the engine reads of a list of granted features. */
export function engineFeaturesOf(granted: readonly GrantedFeature[]): EngineFeature[] {
  return granted.map((g) => ({
    feature: { id: g.feature.id, name: g.feature.name },
    ...(isClassGrant(g.grant) ? { classLevel: g.grant.classLevel } : {}),
    mechanics: g.mechanics,
  }));
}

/** A creature that holds only these features: enough for an effect that asks about nothing else (an unlock, a flat bonus). */
export function subjectOf(
  features: readonly EngineFeature[],
  proficiencyBonus: number,
  level = 1,
  base: Partial<Pick<EngineSubject, "size" | "senses" | "speeds" | "abilityScores" | "armor" | "shield" | "toggles">> = {},
): EngineSubject {
  return {
    level,
    proficiencyBonus,
    abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    conditions: [],
    features,
    armor: "none",
    shield: null,
    toggles: [],
    speeds: {},
    senses: {},
    size: "medium",
    ...base,
  };
}

/**
 * The part of a class row Wild Shape reads: the features the row's class grants
 * at its level (`wildShapeRowsOf`). Whether the class can Wild Shape is whether
 * one of them unlocks it (#911 wave 2b), never what the class is called, so a
 * homebrew "Grovewarden" can and a homebrew class named "Druid" need not.
 */
export interface WildShapeClassRow {
  class_name: string;
  features: readonly EngineFeature[];
  subclass_name: string | null;
  levels: number;
}

/** The part of a class row `wildShapeRowsOf` reads. */
export interface ClassRowLevels {
  class_name: string;
  subclass_name: string | null;
  levels: number;
}

/**
 * Each class row with the features its own class (or subclass) grants at its level, the shape Wild Shape reads. A feat
 * has no granting class, so it is not part of any row.
 */
export function wildShapeRowsOf(rows: readonly ClassRowLevels[], granted: readonly GrantedFeature[]): WildShapeClassRow[] {
  return rows.map((row) => ({
    class_name: row.class_name,
    subclass_name: row.subclass_name,
    levels: row.levels,
    features: engineFeaturesOf(granted.filter((g) => isClassGrant(g.grant) && g.grant.className === row.class_name)),
  }));
}

/** The grantor inputs for a character's species and background, from the computed field its row carries. */
export function originInputsOf(origin: OriginGrants): { species: GrantedSpeciesInput | null; background: GrantedBackgroundInput | null } {
  const { species, background } = origin;
  return {
    species: species === null ? null : {
      speciesName: species.name,
      subraceName: species.subrace === null ? null : species.subrace.name,
      speciesMap: species.features,
      subraceMap: species.subrace === null ? null : species.subrace.features,
    },
    background: backgroundInputOf(background),
  };
}
