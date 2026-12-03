import type { AbilityKey } from "../characterCreation.ts";
import { ELDRITCH_INVOCATION_EFFECTS } from "../../data/eldritchInvocationEffects.ts";
import { fightingStyleOption } from "../../data/fightingStyles.ts";
import { PACT_BOON_OPTIONS_2014 } from "../../data/pactBoons.ts";
import type { ClassFeature } from "../../types/feature.types.ts";
import type { PartyMember } from "../../types/party.types.ts";
import type { Activation, DamageRider, FeatureEffect, FeatureMechanics, Recharge, UsesCost } from "./mechanics.types.ts";
import { parseMechanics } from "./mechanics.ts";
import { ABILITY_KEYS, isMember, isRecord } from "./parsePrimitives.ts";
import { ridersFor, riderDice, scalingAt, usesMaxAt, rechargeAt, type AttackShape } from "./resolve.ts";

/**
 * What a character has from its features and feats (#976), derived from the
 * class definitions' per-level id lists plus the feats stored on the character.
 * Pure: the composable fetches, this decides. Mechanics are read through
 * `parseMechanics` because the jsonb is untrusted.
 */

/** What is spent of each feature pool, by `FeatureUses.key`; no entry is none spent (`party_members.resources_used`). */
export type ResourcesUsed = PartyMember["resources_used"];

export type FeatureGrant =
  | {
      kind: "class" | "subclass";
      className: string;
      subclassName: string | null;
      /** The character's level in the granting class. */
      classLevel: number;
      /** Every class level (<= classLevel) at which the table lists the feature. */
      levelsGained: number[];
    }
  | { kind: "feat"; via: "level" | "origin"; atLevel: number | null }
  /** A trait of the character's species or chosen subrace (#911 wave 3a): granted by what the character is, not by a class. */
  | { kind: "species"; speciesName: string; subraceName: string | null }
  | { kind: "subrace"; speciesName: string; subraceName: string | null }
  /** The feature of the character's background (#911 wave 3b): granted by where the character comes from. */
  | { kind: "background"; backgroundName: string }
  /**
   * A feature given to this one character, outside its classes, by the DM or the player (`class_choices.granted_features`, #911):
   * the home of a bespoke number. It is not a feat, so it is never counted as one and has no level.
   */
  | { kind: "granted"; atLevel: null };

/** The grant of a feature a class or subclass gives, narrowed; false for a feat and for a species trait. */
export function isClassGrant(grant: FeatureGrant): grant is Extract<FeatureGrant, { kind: "class" | "subclass" }> {
  return grant.kind === "class" || grant.kind === "subclass";
}

export interface GrantedFeature {
  feature: ClassFeature;
  mechanics: FeatureMechanics;
  grant: FeatureGrant;
  scalingValue: string | null;
  /**
   * A feat taken at a level: the ability this character raised with it, from that level's record
   * (`chosenFeatAbility`). Absent for everything else, and for a feat with none recorded (an origin feat).
   */
  featAbility?: AbilityKey;
}

/**
 * The ability a level's record says was raised for a feat (`LevelChoiceRecord.featAbilityChoices`). The one reader of
 * that field, shared by the spell grant at level-up and the effect numbers on the sheet. Untrusted jsonb: anything
 * that is not an ability is none.
 */
export function chosenFeatAbility(record: unknown, featId: string): AbilityKey | null {
  if (!isRecord(record) || !isRecord(record.featAbilityChoices)) return null;
  const chosen = record.featAbilityChoices[featId];
  return isMember(ABILITY_KEYS, chosen) ? chosen : null;
}

/** The record of the level a feat was taken at, read out of `level_choices`; null when the level has no record. */
function levelRecord(levelChoices: Record<string, unknown>, level: number): unknown {
  const entry = levelChoices[String(level)];
  return isRecord(entry) ? entry.record : null;
}

export interface GrantedClassInput {
  className: string;
  subclassName: string | null;
  levels: number;
  classMap: Record<string, string[]> | null;
  subclassMap: Record<string, string[]> | null;
}

/** The part of a species (and its chosen subrace) that grants features: its per-level id maps. */
export interface GrantedSpeciesInput {
  speciesName: string;
  subraceName: string | null;
  speciesMap: Record<string, string[]> | null;
  subraceMap: Record<string, string[]> | null;
}

/** The part of a background that grants features: its name and its per-level id map. */
export interface GrantedBackgroundInput {
  backgroundName: string;
  map: Record<string, string[]> | null;
}

export interface GrantedFeaturesInput {
  classes: GrantedClassInput[];
  /** The character's species and subrace, whose trait rows are granted beside the classes' features. Absent: none. */
  species?: GrantedSpeciesInput | null;
  /** The character's background, whose feature row is granted beside the species' traits. Absent: none. */
  background?: GrantedBackgroundInput | null;
  /** Must also hold the replacement rows named in `class_choices.feature_swaps` (see `featureIdsNeeded`). */
  featuresById: ReadonlyMap<string, ClassFeature>;
  classChoices: Record<string, unknown>;
  levelChoices: Record<string, unknown>;
  /** Total character level; a feat has no granting class, so its levels are this. */
  characterLevel: number;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === "string");
}

/** Stored picks as a list; a legacy single string counts as one pick, anything else as none. */
export function storedPicks(classChoices: Record<string, unknown>, key: string): string[] {
  if (!Object.hasOwn(classChoices, key)) return [];
  const value = classChoices[key];
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === "string");
  return [];
}

/** Ids of the feats on the character; anything but a string array is ignored (untrusted jsonb). */
export function featIdsOf(classChoices: Record<string, unknown>): string[] {
  return isStringArray(classChoices.feats) ? classChoices.feats : [];
}

/**
 * Ids of the features given to this one character outside its classes (`class_choices.granted_features`); anything but a
 * string array is ignored (untrusted jsonb). Not feats: `featIdsOf` never lists them.
 */
export function grantedFeatureIdsOf(classChoices: Record<string, unknown>): string[] {
  return isStringArray(classChoices.granted_features) ? classChoices.granted_features : [];
}

/**
 * `class_choices.feature_swaps`: `swapKey(class, replaced feature's conceptual_key)` -> id of the
 * optional feature taken instead. Untrusted jsonb, so non-string values drop.
 */
/** The `feature_swaps` key for a feature of one class: the same conceptual key on two classes is two swaps. */
export function swapKey(className: string, conceptualKey: string): string {
  return `${className}:${conceptualKey}`;
}

export function swapsOf(classChoices: Record<string, unknown>): Record<string, string> {
  const raw = classChoices.feature_swaps;
  const out: Record<string, string> = {};
  if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [key, value] of Object.entries(raw)) if (typeof value === "string") out[key] = value;
  }
  return out;
}

/** Every distinct feature id a set of class/subclass maps and feats can grant. Used to fetch them. */
export function featureIdsNeeded(
  classes: GrantedClassInput[],
  classChoices: Record<string, unknown>,
  species?: GrantedSpeciesInput | null,
  background?: GrantedBackgroundInput | null,
): string[] {
  const ids = new Set<string>();
  for (const map of [species?.speciesMap, species?.subraceMap, background?.map]) {
    if (!map) continue;
    for (const list of Object.values(map)) for (const id of list) ids.add(id);
  }
  for (const cls of classes) {
    for (const map of [cls.classMap, cls.subclassMap]) {
      if (!map) continue;
      for (const list of Object.values(map)) for (const id of list) ids.add(id);
    }
  }
  for (const id of featIdsOf(classChoices)) ids.add(id);
  for (const id of grantedFeatureIdsOf(classChoices)) ids.add(id);
  // An alternative feature sits in no class map, so its id is only known from the swap record.
  for (const id of Object.values(swapsOf(classChoices))) ids.add(id);
  return [...ids];
}

/** True when the value, anywhere inside it, is the string `id`. Level-up stores picks under several shapes. */
function mentions(value: unknown, id: string): boolean {
  if (value === id) return true;
  if (Array.isArray(value)) return value.some((v) => mentions(v, id));
  if (value !== null && typeof value === "object") return Object.values(value).some((v) => mentions(v, id));
  return false;
}

/** The character levels whose level-up entry mentions the id, ascending. */
function levelsMentioning(levelChoices: Record<string, unknown>, id: string): number[] {
  return Object.keys(levelChoices)
    .map(Number)
    .filter((n) => Number.isFinite(n) && mentions(levelChoices[String(n)], id))
    .sort((a, b) => a - b);
}

function scalingFor(mechanics: FeatureMechanics, level: number): string | null {
  return mechanics.scaling ? scalingAt(mechanics.scaling, level) : null;
}

/** id -> levels (<= maxLevel, ascending) at which a per-level map lists it, in first-gained order. */
function gainedLevels(map: Record<string, string[]> | null, maxLevel: number): Map<string, number[]> {
  const result = new Map<string, number[]>();
  if (!map) return result;
  const levels = Object.keys(map)
    .map(Number)
    .filter((n) => Number.isFinite(n) && n <= maxLevel)
    .sort((a, b) => a - b);
  for (const level of levels) {
    for (const id of map[String(level)]) {
      const seen = result.get(id);
      if (seen) {
        if (!seen.includes(level)) seen.push(level);
      } else {
        result.set(id, [level]);
      }
    }
  }
  return result;
}

export function grantedFeatures(input: GrantedFeaturesInput): GrantedFeature[] {
  const out: GrantedFeature[] = [];
  const swaps = swapsOf(input.classChoices);

  for (const cls of input.classes) {
    const sources = [
      { kind: "class" as const, map: cls.classMap },
      { kind: "subclass" as const, map: cls.subclassMap },
    ];
    for (const source of sources) {
      const emitted = new Set<string>();
      for (const [id, levelsGained] of gainedLevels(source.map, cls.levels)) {
        let feature = input.featuresById.get(id);
        if (!feature) continue;
        let { mechanics } = parseMechanics(feature.mechanics);
        // An optional feature is never granted by default; it arrives only through a swap record below.
        if (mechanics.replaces !== undefined) continue;
        // A swap puts the replacement where the replaced feature stood, at the same levels.
        const key = feature.conceptual_key;
        const swappedKey = key === null || key === undefined ? null : swapKey(cls.className, key);
        const swappedId = swappedKey !== null && Object.hasOwn(swaps, swappedKey) ? swaps[swappedKey] : null;
        const replacement = swappedId === null ? undefined : input.featuresById.get(swappedId);
        if (replacement) {
          feature = replacement;
          mechanics = parseMechanics(replacement.mechanics).mechanics;
        }
        if (emitted.has(feature.id)) continue;
        emitted.add(feature.id);
        out.push({
          feature,
          mechanics,
          grant: {
            kind: source.kind,
            className: cls.className,
            subclassName: cls.subclassName,
            classLevel: cls.levels,
            levelsGained,
          },
          scalingValue: scalingFor(mechanics, cls.levels),
        });
      }
    }
  }

  out.push(...fightingStyleGrants(input.classes, input.classChoices));
  out.push(...optionGrants(out, input.classChoices));

  // The species' traits and the subrace's, at the levels their maps list them. A trait is the character's from the
  // level its map says; level 1 is always reached, even for a character with no class levels yet.
  if (input.species) {
    const reached = Math.max(input.characterLevel, 1);
    const sources = [
      { kind: "species" as const, map: input.species.speciesMap },
      { kind: "subrace" as const, map: input.species.subraceMap },
    ];
    for (const source of sources) {
      const emitted = new Set<string>();
      for (const [id] of gainedLevels(source.map, reached)) {
        const feature = input.featuresById.get(id);
        if (!feature || emitted.has(id)) continue;
        emitted.add(id);
        const { mechanics } = parseMechanics(feature.mechanics);
        out.push({
          feature,
          mechanics,
          grant: { kind: source.kind, speciesName: input.species.speciesName, subraceName: input.species.subraceName },
          scalingValue: scalingFor(mechanics, input.characterLevel),
        });
      }
    }
  }

  // The background's feature, at the levels its map lists it (level 1, like a species' traits).
  if (input.background) {
    const reached = Math.max(input.characterLevel, 1);
    const emitted = new Set<string>();
    for (const [id] of gainedLevels(input.background.map, reached)) {
      const feature = input.featuresById.get(id);
      if (!feature || emitted.has(id)) continue;
      emitted.add(id);
      const { mechanics } = parseMechanics(feature.mechanics);
      out.push({
        feature,
        mechanics,
        grant: { kind: "background", backgroundName: input.background.backgroundName },
        scalingValue: scalingFor(mechanics, input.characterLevel),
      });
    }
  }

  const originId = typeof input.classChoices.origin_feat_id === "string" ? input.classChoices.origin_feat_id : null;
  const feats: { granted: GrantedFeature; sortLevel: number }[] = [];
  let originUsed = false;
  const takenCount = new Map<string, number>();
  featIdsOf(input.classChoices).forEach((id) => {
    const feature = input.featuresById.get(id);
    if (!feature) return;
    const { mechanics } = parseMechanics(feature.mechanics);
    // The origin feat is the first occurrence of its id; it is the background's, not a level's.
    const isOrigin = originId === id && !originUsed;
    if (isOrigin) originUsed = true;
    let atLevel: number | null = null;
    if (!isOrigin) {
      const nth = takenCount.get(id) ?? 0;
      takenCount.set(id, nth + 1);
      const levels = levelsMentioning(input.levelChoices, id);
      atLevel = nth < levels.length ? levels[nth] : null;
    }
    // Taken twice, each grant reads its own level's record.
    const featAbility = atLevel === null ? null : chosenFeatAbility(levelRecord(input.levelChoices, atLevel), id);
    feats.push({
      granted: {
        feature,
        mechanics,
        grant: { kind: "feat", via: isOrigin ? "origin" : "level", atLevel },
        scalingValue: scalingFor(mechanics, input.characterLevel),
        ...(featAbility === null ? {} : { featAbility }),
      },
      sortLevel: atLevel === null ? 0 : atLevel,
    });
  });
  feats.sort((a, b) => a.sortLevel - b.sortLevel);
  for (const f of feats) out.push(f.granted);

  // What was given to this one character: its own list, read like a feat's row but counted as none.
  const given = new Set<string>();
  for (const id of grantedFeatureIdsOf(input.classChoices)) {
    const feature = input.featuresById.get(id);
    if (!feature || given.has(id)) continue;
    given.add(id);
    const { mechanics } = parseMechanics(feature.mechanics);
    out.push({ feature, mechanics, grant: { kind: "granted", atLevel: null }, scalingValue: scalingFor(mechanics, input.characterLevel) });
  }
  return out;
}

/** The id a fighting style option is granted under: it has no row, so its id is made from the set and its key. */
export function fightingStyleFeatureId(key: string): string {
  return `option:fighting_style:${key}`;
}

/** True for a feature made by `fightingStyleFeatureId`: the style a character picked, which has no row of its own. */
export function isFightingStyleOptionFeature(id: string): boolean {
  return id.startsWith("option:fighting_style:");
}

/** An option as the feature it grants: a name and its effects, with no row behind it. */
function optionFeature(id: string, name: string, effects: Pick<FeatureMechanics, "passive" | "riders" | "weapon_dice"> | undefined): ClassFeature {
  return {
    id,
    user_id: null,
    campaign_id: null,
    name,
    description: null,
    kind: "feature",
    feat_category: null,
    prerequisites: null,
    repeatable: false,
    ability_increase: null,
    mechanics: effects === undefined ? {} : { ...effects },
    source: null,
    prerequisite: null,
    tags: [],
    open5e_import: false,
    created_at: "",
    updated_at: "",
  };
}

/**
 * The 2014 fighting styles the character has picked (`class_choices.fighting_style`, a list of option keys),
 * each as a feature granted by the class that offers it, so what a style does reaches every resolver like any other effect. A
 * style no class of the character offers grants nothing.
 */
function fightingStyleGrants(classes: readonly GrantedClassInput[], classChoices: Record<string, unknown>): GrantedFeature[] {
  const out: GrantedFeature[] = [];
  const seen = new Set<string>();
  const picks = isStringArray(classChoices.fighting_style) ? classChoices.fighting_style : [];
  for (const picked of picks) {
    for (const cls of classes) {
      const option = fightingStyleOption(cls.className, picked);
      if (option === null) continue;
      const feature = optionFeature(fightingStyleFeatureId(option.key), option.name, option.mechanics);
      if (seen.has(feature.id)) break;
      seen.add(feature.id);
      out.push({
        feature,
        mechanics: feature.mechanics,
        grant: { kind: "class", className: cls.className, subclassName: cls.subclassName, classLevel: cls.levels, levelsGained: [] },
        scalingValue: null,
      });
      break;
    }
  }
  return out;
}

/**
 * The warlock-style options a character picked that carry an effect (a Pact Boon, an Eldritch Invocation), each as a feature granted
 * by the class whose feature offers the pick: the choice that names the option set says where the picks are stored (`class_choices[key]`),
 * so no class is named here. A pick that carries no effect grants nothing.
 */
function optionGrants(granted: readonly GrantedFeature[], classChoices: Record<string, unknown>): GrantedFeature[] {
  const out: GrantedFeature[] = [];
  const seen = new Set<string>();
  for (const offer of granted) {
    if (!isClassGrant(offer.grant)) continue;
    for (const choice of offer.mechanics.choices ?? []) {
      if (choice.pick.kind !== "option") continue;
      const set = choice.pick.set;
      if (set !== "eldritch_invocation" && set !== "pact_boon") continue;
      for (const picked of storedPicks(classChoices, choice.key)) {
        // A 2024 Pact boon is stored among the invocations, so an invocation name falls back to the pact options.
        const invocation = set === "eldritch_invocation" ? ELDRITCH_INVOCATION_EFFECTS.get(picked) : undefined;
        const pact = invocation === undefined ? PACT_BOON_OPTIONS_2014.find((o) => o.name === picked) : undefined;
        const found = invocation !== undefined ? invocation : pact === undefined ? null : { key: pact.key, passive: pact.passive };
        if (found === null) continue;
        const id = `option:${set}:${found.key}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const feature = optionFeature(id, picked, found.passive === undefined ? undefined : { passive: [...found.passive] });
        out.push({ feature, mechanics: feature.mechanics, grant: { ...offer.grant, levelsGained: [] }, scalingValue: null });
      }
    }
  }
  return out;
}

/** The level a feature's numbers read: the granting class's, or the character's for a feat or a species trait. */
function levelOf(granted: GrantedFeature, characterLevel: number): number {
  return isClassGrant(granted.grant) ? granted.grant.classLevel : characterLevel;
}

/** The die a character's bare hands deal ("d6", "1d8") among its granted features (the scaling whose `use` is `unarmed_die`), or null. */
export function martialArtsDieOf(granted: readonly GrantedFeature[]): string | null {
  const g = granted.find((f) => f.mechanics.scaling?.use === "unarmed_die");
  return g ? g.scalingValue : null;
}

export interface ResourcePool {
  key: string;
  label: string;
  max: number | "unlimited";
  recharge: Recharge;
  shortRestRegain: number | null;
  pool: boolean;
  /** Names of the features that feed the pool. */
  sources: string[];
}

/**
 * What a pool is called on the sheet. A key the character has no pool for
 * (a cost no feature of theirs provides) reads as words, never as a raw key.
 */
export function poolLabel(pools: readonly ResourcePool[], key: string): string {
  return pools.find((p) => p.key === key)?.label ?? key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export interface PoolContext {
  proficiencyBonus: number;
  abilityScores: Record<AbilityKey, number>;
  characterLevel: number;
}

/** What a pool's maximum reads on a character: its proficiency bonus, its ability scores and the levels it has spent. */
export function poolContextOf(
  member: Pick<PartyMember, "proficiency_bonus">,
  scores: Record<AbilityKey, number>,
  characterLevel: number,
): PoolContext {
  return {
    proficiencyBonus: member.proficiency_bonus,
    abilityScores: scores,
    characterLevel,
  };
}

/**
 * The class (or subclass) that holds a resource pool a rule hangs on (#911 wave 9): the highest-level grant, among a class's
 * or subclass's features, of one whose `mechanics.uses.key` is in `keys`. Holding the pool IS the gate, so a class with
 * another name qualifies and a class that is merely called "Monk" without the pool does not. A feat's or a species' grant is
 * not a class level, so a feat that carries a few sorcery points makes nobody a sorcerer. Null when nothing holds one.
 */
export function poolHolder(granted: readonly GrantedFeature[], keys: readonly string[]): { className: string; level: number } | null {
  let holder: { className: string; level: number } | null = null;
  for (const g of granted) {
    if (!isClassGrant(g.grant)) continue;
    const key = g.mechanics.uses?.key;
    if (key === undefined || !keys.includes(key)) continue;
    if (holder === null || g.grant.classLevel > holder.level) holder = { className: g.grant.className, level: g.grant.classLevel };
  }
  return holder;
}

/** The level a pool-gated rule counts at: the holder's class level, 0 when nothing holds the pool. */
export function poolLevel(granted: readonly GrantedFeature[], keys: readonly string[]): number {
  return poolHolder(granted, keys)?.level ?? 0;
}

/**
 * Whether a class (and its subclass) grants, by `level`, a feature that unlocks `system` (#911 wave 9): the same question
 * the server asks with `private.holds_unlock`, put over the per-level id maps a class row is pinned to, for a surface that
 * has no character yet (the level-up wizard, asking before the level is taken). A map or id that is not found grants nothing.
 */
export function mapsUnlock(
  maps: readonly (Record<string, string[]> | null | undefined)[],
  level: number,
  featuresById: ReadonlyMap<string, ClassFeature>,
  system: string,
): boolean {
  for (const map of maps) {
    if (!map) continue;
    for (const [at, ids] of Object.entries(map)) {
      if (!(Number(at) <= level)) continue;
      for (const id of ids) {
        const row = featuresById.get(id);
        if (row === undefined) continue;
        const passive = parseMechanics(row.mechanics).mechanics.passive;
        if (passive?.some((e) => e.kind === "unlocks" && e.system === system)) return true;
      }
    }
  }
  return false;
}

function biggerMax(a: number | "unlimited", b: number | "unlimited"): boolean {
  if (a === "unlimited") return false;
  if (b === "unlimited") return true;
  return b > a;
}

/**
 * One pool per `uses.key`. A key two features share (Channel Divinity from
 * Cleric and Paladin) is one pool at the larger maximum: the multiclassing rule
 * is that gaining the feature again gives no additional uses.
 */
export function resourcePools(granted: GrantedFeature[], ctx: PoolContext): ResourcePool[] {
  const pools = new Map<string, ResourcePool>();
  for (const g of granted) {
    const uses = g.mechanics.uses;
    if (!uses) continue;
    const classLevel = levelOf(g, ctx.characterLevel);
    const max = usesMaxAt(uses, {
      classLevel,
      proficiencyBonus: ctx.proficiencyBonus,
      abilityScores: ctx.abilityScores,
    });
    // No uses yet at this level (Deft Explorer's Tireless before 10th): nothing to spend, so no pool to show as "0 / 0".
    if (max === 0) continue;
    const recharge = rechargeAt(uses, classLevel);
    const regain = uses.short_rest_regain === undefined ? null : uses.short_rest_regain;
    const existing = pools.get(uses.key);
    if (!existing) {
      pools.set(uses.key, {
        key: uses.key,
        label: uses.label,
        max,
        recharge,
        shortRestRegain: regain,
        pool: uses.pool,
        sources: [g.feature.name],
      });
      continue;
    }
    if (!existing.sources.includes(g.feature.name)) existing.sources.push(g.feature.name);
    if (biggerMax(existing.max, max)) {
      existing.max = max;
      existing.label = uses.label;
      existing.recharge = recharge;
    }
    if (regain !== null && (existing.shortRestRegain === null || regain > existing.shortRestRegain)) {
      existing.shortRestRegain = regain;
    }
    if (uses.pool) existing.pool = true;
  }
  return [...pools.values()];
}

/** How a pool comes back: a short-rest (or per-turn) pool on a short rest, any other on a long one. */
export function restOf(recharge: Recharge): "short" | "long" {
  return recharge === "turn" || recharge === "short" ? "short" : "long";
}

export interface ActionEntry {
  featureId: string;
  featureName: string;
  name: string;
  activation: Activation;
  spends: UsesCost | null;
  toggleKey: string | null;
  isSubAction: boolean;
  /** What rolling it does, or null when it only spends or switches something. */
  effect: FeatureEffect | null;
  /** The level the effect's dice read: the granting class's, or the character's for a feat. */
  effectLevel: number;
  /** The granting class, whose spell save DC and attack a "spell" effect uses; null for a feat. */
  className: string | null;
  /** The ability the character raised with the feat behind the entry, or null (not a feat, or none recorded). */
  featAbility: AbilityKey | null;
}

/** `characterLevel` is the level a feat's effect reads; a class feature reads its granting class's. */
export function actionsByActivation(granted: GrantedFeature[], characterLevel: number): Record<Activation, ActionEntry[]> {
  const result: Record<Activation, ActionEntry[]> = { action: [], bonus_action: [], reaction: [], special: [] };
  // A feature gained twice (a feat taken again, a key in class and subclass) is one thing to do.
  const seen = new Set<string>();
  for (const g of granted) {
    if (seen.has(g.feature.id)) continue;
    seen.add(g.feature.id);
    const m = g.mechanics;
    // A feature with uses of its own and no sub-actions spends one each time
    // it is used, unless it names another cost: Action Surge, Second Wind,
    // Tempest's Rebuke. A pool (Lay on Hands, sorcery points) is spent in
    // chosen amounts, so it always names its costs. A sub-action never takes
    // that default: it is often a follow-up (a damage tick, "End the
    // transformation"), so it costs only what it names in its own `spends`.
    const ownUse: UsesCost | undefined = m.uses && !m.uses.pool ? { key: m.uses.key, amount: 1 } : undefined;
    const spends = m.spends ?? m.toggle?.spends ?? ((m.actions?.length ?? 0) > 0 ? undefined : ownUse);
    // A feature that only groups its sub-actions (Cunning Action: Dash,
    // Disengage, Hide) is not a thing to do of its own: listing it beside them
    // says the same thing twice. One that spends or switches something is.
    const onlyGroups = (m.actions?.length ?? 0) > 0 && !spends && !m.toggle && !m.effect;
    const effectLevel = levelOf(g, characterLevel);
    const className = isClassGrant(g.grant) ? g.grant.className : null;
    const featAbility = g.featAbility === undefined ? null : g.featAbility;
    // A feature that rolls or switches something but names no action is still something to do: "special".
    const activation = m.activation ?? (m.effect || m.toggle ? "special" : undefined);
    if (activation && !onlyGroups) {
      result[activation].push({
        featureId: g.feature.id,
        featureName: g.feature.name,
        name: g.feature.name,
        activation,
        spends: spends ? { key: spends.key, amount: spends.amount } : null,
        toggleKey: m.toggle ? m.toggle.key : null,
        isSubAction: false,
        effect: m.effect ?? null,
        effectLevel,
        className,
        featAbility,
      });
    }
    for (const sub of m.actions ?? []) {
      result[sub.activation].push({
        featureId: g.feature.id,
        featureName: g.feature.name,
        name: sub.name,
        activation: sub.activation,
        spends: sub.spends ? { key: sub.spends.key, amount: sub.spends.amount } : null,
        toggleKey: null,
        isSubAction: true,
        effect: sub.effect ?? null,
        effectLevel,
        className,
        featAbility,
      });
    }
  }
  return result;
}

export function activeToggles(classChoices: Record<string, unknown>): Set<string> {
  const on = new Set<string>();
  const suffix = "_active";
  for (const [key, value] of Object.entries(classChoices)) {
    if (value === true && key.endsWith(suffix) && key.length > suffix.length) {
      on.add(key.slice(0, -suffix.length));
    }
  }
  return on;
}

export interface OfferedRider {
  featureId: string;
  rider: DamageRider;
  /** The dice or flat expression to add; null for a flat rider (needs the character, see `riderFlatValue`) or when unavailable at this level/slot. */
  dice: string | null;
  /** Level in the granting class, which a flat rider's "class level" reads; null for a feat (the character's total level applies). */
  classLevel: number | null;
}

export function damageRidersFor(
  granted: GrantedFeature[],
  attack: AttackShape,
  toggles: ReadonlySet<string>,
  slotLevel?: number,
): OfferedRider[] {
  const offered: OfferedRider[] = [];
  const seen = new Set<string>();
  for (const g of granted) {
    if (seen.has(g.feature.id) || !g.mechanics.riders) continue;
    seen.add(g.feature.id);
    for (const rider of ridersFor(g.mechanics.riders, attack, toggles)) {
      offered.push({
        featureId: g.feature.id,
        rider,
        dice: riderDice(rider, { scalingValue: g.scalingValue, slotLevel }),
        classLevel: isClassGrant(g.grant) ? g.grant.classLevel : null,
      });
    }
  }
  return offered;
}
