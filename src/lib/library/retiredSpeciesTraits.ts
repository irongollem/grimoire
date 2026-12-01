import { withStatedSenses } from "@/lib/library/traitSenses";
import { tiptapToPlainText } from "@/lib/tiptap/tiptapText";
import type { FeatureMechanics, FeatureSpellGrant } from "@/rules/features/mechanics.types";
import type { PassiveEffect } from "@/systems/dnd5e/engine/effects.types";

type Row = Record<string, unknown>;

/**
 * A species as an older world bundle carries it: `traits` as prose (a trait's `carries_as_larger` flag inside it), the
 * `natural_armor_ac` column, and each subrace's own `traits`. #911 wave 3a made every trait a feature row, so those
 * columns are gone from the table, and an old file is not an error but older than the schema. This turns them into the
 * current shape on the way in, the way the migration did for the stored rows (`20261130162333`): a row per trait carrying
 * its carry effect, the natural armour on the trait whose words state it (else a "Natural Armor" trait), and the senses its
 * words state (`withStatedSenses`), with the species and each subrace listing the rows in `features`. A bundle with
 * several import paths would need one upgrade; only the world bundle carries species (a campaign backup does not).
 * Pure but for the fresh row ids; returns new rows and leaves its input alone.
 */

const ARMOR_WORDS = /arm[ou]+r class/i;
const ADDS_DEX = /(?:plus|\+)\s*(?:your\s+)?dexterity/i;
const ADDS_CON = /(?:plus|\+)\s*(?:your\s+)?constitution/i;
const NO_SHIELD = /(?:cannot|can't|can not|may not|unable to)\s+(?:use|carry|wield|benefit)[^.]{0,20}shield/i;

const CARRY_EFFECT: PassiveEffect = { kind: "size", purpose: "carry", steps: 1 };

function naturalArmorEffect(base: number, text: string): PassiveEffect {
  const ability = ADDS_DEX.test(text) ? "dex" : ADDS_CON.test(text) ? "con" : null;
  return {
    kind: "ac_base",
    label: "Natural Armor",
    base,
    add: ability ? [{ kind: "ability", ability }] : [],
    allows_shield: !NO_SHIELD.test(text),
  };
}

interface OldTrait {
  name: string;
  description: string;
  carries_as_larger?: boolean;
}

function oldTraits(value: unknown): OldTrait[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (typeof entry !== "object" || entry === null) return [];
    const trait = entry as Record<string, unknown>;
    const name = typeof trait.name === "string" ? trait.name : "";
    if (!name) return [];
    return [{
      name,
      description: typeof trait.description === "string" ? trait.description : "",
      ...(trait.carries_as_larger === true ? { carries_as_larger: true } : {}),
    }];
  });
}

function mechanicsOf(trait: OldTrait, armor: PassiveEffect | null): FeatureMechanics {
  const passive: PassiveEffect[] = [...(trait.carries_as_larger ? [CARRY_EFFECT] : []), ...(armor ? [armor] : [])];
  return withStatedSenses(passive.length > 0 ? { passive } : {}, trait.description, trait.name);
}

function traitRow(trait: OldTrait, mechanics: FeatureMechanics, species: Row): Row {
  return {
    id: crypto.randomUUID(),
    name: trait.name,
    description: trait.description,
    kind: "species_trait",
    ruleset: species.ruleset ?? null,
    source: species.source ?? null,
    mechanics,
  };
}

const levelOne = (ids: string[]): Record<string, string[]> => (ids.length === 0 ? {} : { "1": ids });

/** True for a species row whose traits are still prose on it. */
function hasProseTraits(row: Row): boolean {
  return "traits" in row || "natural_armor_ac" in row
    || (Array.isArray(row.subraces) && (row.subraces as Row[]).some((sub) => "traits" in sub));
}

/** True for a species row written before traits were feature rows, before the disguise was a trait's effect, or before its spells were on its traits (#911 wave 9, 10). */
export function isRetiredSpecies(row: Row): boolean {
  return hasProseTraits(row) || "is_shapeshifter" in row || "granted_spells" in row;
}

const DISGUISE_UNLOCK: PassiveEffect = { kind: "unlocks", system: "disguise" };

function holdsDisguise(row: Row, known: readonly Row[]): boolean {
  const features = typeof row.features === "object" && row.features !== null ? Object.values(row.features) : [];
  const ids = new Set(features.flatMap((list) => (Array.isArray(list) ? list : [])));
  return known.some((trait) => {
    if (!ids.has(trait.id)) return false;
    const mechanics = trait.mechanics;
    const passive = typeof mechanics === "object" && mechanics !== null ? (mechanics as Row).passive : null;
    return Array.isArray(passive) && passive.some((e) => typeof e === "object" && e !== null && (e as Row).kind === "unlocks" && (e as Row).system === "disguise");
  });
}

/**
 * A species of a file that still carries `is_shapeshifter` (the column is gone, #911 wave 9): when true, the species gains a
 * "Shapechanger" trait that unlocks the disguise, as migration 20261201202617 did for the stored rows, unless a trait it
 * already lists does. The flag is never carried on.
 */
function withoutShapeshifterFlag(row: Row, known: readonly Row[], traits: Row[]): Row {
  if (!("is_shapeshifter" in row)) return row;
  const { is_shapeshifter: flagged, ...rest } = row;
  if (flagged !== true || holdsDisguise(rest, [...known, ...traits])) return rest;
  const made = traitRow(
    { name: "Shapechanger", description: JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "You can change your appearance to that of another species." }] }] }) },
    { passive: [DISGUISE_UNLOCK] },
    rest,
  );
  traits.push(made);
  const features = typeof rest.features === "object" && rest.features !== null ? (rest.features as Record<string, unknown>) : {};
  const levelOneIds = Array.isArray(features["1"]) ? features["1"] : [];
  return { ...rest, features: { ...features, "1": [...levelOneIds, made.id] } };
}

const FREE_PICK_TEXT = "You also learn a spell of your choice: add it on your spell list under Innate.";

interface SpellGroup {
  label: string;
  level: number;
  subrace: string | null;
  spells: FeatureSpellGrant[];
  freePick: boolean;
}

/**
 * A species of a file that still carries `granted_spells` (the column is gone, #911 wave 10): the spells a species gives are
 * on its trait rows now. Each group of entries sharing a source label, level and subrace becomes a trait row holding them as
 * `grants.spells` and is listed at that level on the species' map, or on its subrace's; as the migration
 * `20261201222233` did for the stored rows. A group with a free pick says so in the trait's words, and a subrace the species
 * no longer has gives its spells to nobody, as the old list did.
 */
function withoutGrantedSpells(row: Row, traits: Row[]): Row {
  if (!("granted_spells" in row)) return row;
  const { granted_spells: old, ...rest } = row;
  const groups = new Map<string, SpellGroup>();
  for (const entry of Array.isArray(old) ? old : []) {
    const grant: Row = typeof entry === "string" ? { spell_id: entry } : typeof entry === "object" && entry !== null ? (entry as Row) : {};
    const label = typeof grant.source_label === "string" && grant.source_label.trim() ? grant.source_label.trim() : "Innate spells";
    const level = typeof grant.min_level === "number" && grant.min_level >= 1 ? Math.trunc(grant.min_level) : 1;
    const subrace = typeof grant.subrace === "string" && grant.subrace.trim() ? grant.subrace.trim() : null;
    const key = JSON.stringify([label, level, subrace]);
    const group = groups.get(key) ?? { label, level, subrace, spells: [], freePick: false };
    groups.set(key, group);
    if (typeof grant.spell_id !== "string" || !grant.spell_id) {
      group.freePick = true;
      continue;
    }
    group.spells.push({
      spell_id: grant.spell_id,
      ...(grant.casting_ability === "int" || grant.casting_ability === "wis" || grant.casting_ability === "cha" ? { casting_ability: grant.casting_ability } : {}),
      ...(typeof grant.uses_per_day === "number" && grant.uses_per_day >= 1
        ? { free_cast: { uses: grant.uses_per_day, resets_on: grant.resets_on === "short_rest" ? "short_rest" : "long_rest" } }
        : {}),
    });
  }
  const features: Record<string, string[]> = {};
  const subraceMaps = new Map<string, Record<string, string[]>>();
  const list = (map: Record<string, string[]>, level: number, id: string) => {
    map[String(level)] = [...(map[String(level)] ?? []), id];
  };
  const subraces = Array.isArray(rest.subraces) ? (rest.subraces as Row[]) : null;
  for (const group of groups.values()) {
    const sub = group.subrace === null ? null : subraces?.find((candidate) => candidate.name === group.subrace);
    if (group.subrace !== null && !sub) continue;
    const made = traitRow(
      {
        name: group.label,
        description: group.freePick ? JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: FREE_PICK_TEXT }] }] }) : "",
      },
      group.spells.length > 0 ? { grants: { spells: group.spells } } : {},
      rest,
    );
    traits.push(made);
    if (sub && group.subrace !== null) {
      const map = subraceMaps.get(group.subrace) ?? { ...(typeof sub.features === "object" && sub.features !== null ? (sub.features as Record<string, string[]>) : {}) };
      list(map, group.level, made.id as string);
      subraceMaps.set(group.subrace, map);
    } else {
      list(features, group.level, made.id as string);
    }
  }
  const own: Record<string, string[]> = typeof rest.features === "object" && rest.features !== null ? { ...(rest.features as Record<string, string[]>) } : {};
  for (const [level, ids] of Object.entries(features)) own[level] = [...(own[level] ?? []), ...ids];
  return {
    ...rest,
    features: own,
    ...(subraces ? { subraces: subraces.map((candidate) => (subraceMaps.has(String(candidate.name)) ? { ...candidate, features: subraceMaps.get(String(candidate.name)) } : candidate)) } : {}),
  };
}

/**
 * The species with their traits as rows: `species` in the current shape, `traits` the new rows (ids not yet the importer's own).
 * `known` are the trait rows the file already carries beside its species.
 */
export function upgradeRetiredSpecies(rows: readonly Row[], known: readonly Row[] = []): { species: Row[]; traits: Row[] } {
  const traits: Row[] = [];
  const upgradeProse = (row: Row): Row => {
    if (!hasProseTraits(row)) return row;
    const { traits: _old, natural_armor_ac: oldArmor, ...rest } = row;
    const own = oldTraits(row.traits);
    const base = typeof oldArmor === "number" ? oldArmor : null;
    // The trait whose own words state the base carries it; with none, a trait of its own does.
    const carrier = base === null ? -1 : own.findIndex((t) => ARMOR_WORDS.test(tiptapToPlainText(t.description)) && new RegExp(`\\b${base}\\b`).test(tiptapToPlainText(t.description)));
    const ids: string[] = [];
    own.forEach((trait, i) => {
      const armor = i === carrier && base !== null ? naturalArmorEffect(base, tiptapToPlainText(trait.description)) : null;
      const made = traitRow(trait, mechanicsOf(trait, armor), row);
      traits.push(made);
      ids.push(made.id as string);
    });
    if (base !== null && carrier < 0) {
      const made = traitRow(
        { name: "Natural Armor", description: JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: `When you are not wearing armor, your base Armor Class is ${base}.` }] }] }) },
        { passive: [naturalArmorEffect(base, "")] },
        row,
      );
      traits.push(made);
      ids.push(made.id as string);
    }
    const subraces = Array.isArray(row.subraces)
      ? (row.subraces as Row[]).map((sub) => {
          const { traits: oldSub, ...subRest } = sub;
          const subIds = oldTraits(oldSub).map((trait) => {
            const made = traitRow(trait, mechanicsOf(trait, null), row);
            traits.push(made);
            return made.id as string;
          });
          return { ...subRest, features: levelOne(subIds) };
        })
      : row.subraces;
    return { ...rest, features: levelOne(ids), subraces };
  };
  const species = rows.map((row) => withoutGrantedSpells(withoutShapeshifterFlag(upgradeProse(row), known, traits), traits));
  return { species, traits };
}
