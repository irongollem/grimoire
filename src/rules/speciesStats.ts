import type { SpeciesSize, SpeciesSpeed, SpeciesSubrace } from "../types/species.types.ts";
import type { RulesetKey } from "../types/ruleset.types.ts";
import type { EngineFeature } from "../systems/dnd5e/engine/subject.types.ts";
import { resolveAc, resolveSenses } from "../systems/dnd5e/engine/resolve.ts";
import { subjectOf } from "./features/classEngine.ts";

/**
 * What a character of a species (and, optionally, one of its subraces) is:
 * size, speeds and languages. A subrace changes its parent (see
 * `SpeciesSubrace`): size replaces, speed replaces mode by mode, languages add.
 * Some species leave a value wholly to the subrace ("Your size is determined by
 * your Heritage Subrace"), so reading the parent alone is wrong for them.
 */
/** What a subrace changes about its parent: the part of a subrace, or of one being written, these helpers read. */
export type SpeciesSubraceStats = Pick<SpeciesSubrace, "name" | "size" | "speed" | "languages">;

export interface SpeciesStatsSource {
  size: SpeciesSize | null;
  speed: SpeciesSpeed | null;
  /** A library row's `languages` is a nullable text[]: null grants none. */
  languages: string[] | null;
  subraces: readonly SpeciesSubraceStats[] | null;
}

/** Walking speed when nothing states one: a custom species' starting value, and the 5e baseline. */
export const DEFAULT_WALK_SPEED = 30;

export function findSubrace<S extends SpeciesSubraceStats>(species: { subraces: readonly S[] | null }, subraceName: string | null | undefined): S | null {
  if (!subraceName) return null;
  return species.subraces?.find((subrace) => subrace.name === subraceName) ?? null;
}

export function effectiveSize(species: SpeciesStatsSource, subraceName?: string | null): SpeciesSize | null {
  return findSubrace(species, subraceName)?.size ?? species.size;
}

export function effectiveSpeed(species: SpeciesStatsSource, subraceName?: string | null): SpeciesSpeed | null {
  const merged: SpeciesSpeed = { ...species.speed, ...findSubrace(species, subraceName)?.speed };
  return Object.keys(merged).length ? merged : null;
}

/** The species' languages and the subrace's, each once, parent's first. */
export function effectiveLanguages(species: SpeciesStatsSource, subraceName?: string | null): string[] {
  return [...new Set([...(species.languages ?? []), ...(findSubrace(species, subraceName)?.languages ?? [])])];
}

/**
 * True when every character of this species ends up with a walking speed:
 * the species states one, or it has subraces and each states one. The
 * database holds `species` and `library_species` to the same rule (check
 * constraint `*_walk_speed_present`).
 */
export function speciesHasWalkSpeed(species: Pick<SpeciesStatsSource, "speed" | "subraces">): boolean {
  if (typeof species.speed?.walk === "number") return true;
  const subraces = species.subraces ?? [];
  return subraces.length > 0 && subraces.every((subrace) => typeof subrace.speed?.walk === "number");
}

/** True when the species leaves its walking speed to the subrace, so a character needs one chosen to have a speed. */
export function walkSpeedFromSubrace(species: Pick<SpeciesStatsSource, "speed" | "subraces">): boolean {
  return typeof species.speed?.walk !== "number" && speciesHasWalkSpeed(species);
}

/** The 5e baseline walk when neither the species nor every subrace states one (mirrors `*_walk_speed_present`). */
export function withWalkSpeed<T extends { speed: SpeciesSpeed | null }>(
  fields: T,
  subraces: readonly SpeciesSubraceStats[] | null,
): T {
  if (speciesHasWalkSpeed({ speed: fields.speed, subraces: subraces ? [...subraces] : null })) return fields;
  return { ...fields, speed: { ...fields.speed, walk: DEFAULT_WALK_SPEED } };
}

/** A species with no size of its own whose subraces state one (darakhul, gearforged). */
export function speciesSizeFromSubrace(species: Pick<SpeciesStatsSource, "size" | "subraces">): boolean {
  return !species.size && !!species.subraces?.some((subrace) => subrace.size);
}

const SPEED_MODE_LABELS: Record<keyof SpeciesSpeed, string> = {
  walk: "Walk",
  fly: "Fly",
  swim: "Swim",
  climb: "Climb",
  burrow: "Burrow",
};

/** A speed as pills ("Walk 30ft"); a mode at zero or absent is left out. */
export function speedLabels(speed: SpeciesSpeed | null | undefined): string[] {
  if (!speed) return [];
  return (Object.keys(SPEED_MODE_LABELS) as (keyof SpeciesSpeed)[])
    .filter((mode) => typeof speed[mode] === "number" && speed[mode]! > 0)
    .map((mode) => `${SPEED_MODE_LABELS[mode]} ${speed[mode]}ft`);
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** What a subrace changes about its parent: size, speeds and extra languages, as pills. */
export function subraceStatPills(subrace: SpeciesSubraceStats): string[] {
  return [
    ...(subrace.size ? [capitalize(subrace.size)] : []),
    ...speedLabels(subrace.speed),
    ...(subrace.languages ?? []).map((lang) => `Lang: ${lang}`),
  ];
}

/**
 * One speed mode edited from a text field. An empty, non-numeric or negative
 * entry removes the mode (an absent mode means "as the species", never a stored
 * null); anything else sets it. Returns a new speed.
 */
export function setSpeedMode(
  speed: SpeciesSpeed,
  mode: keyof SpeciesSpeed,
  raw: string | number | null,
): SpeciesSpeed {
  const value = typeof raw === "number" ? raw : parseInt(String(raw));
  const { [mode]: _removed, ...rest } = speed;
  if (raw === null || Number.isNaN(value) || value < 0) return rest;
  return { ...rest, [mode]: value };
}

/**
 * How far a character sees by darkvision, in feet (0 when it has none): the engine's senses over the features its species
 * and subrace grant. A trait says so as a `sense` effect with its range in its own `mechanics.passive`; neither the
 * trait's name nor its prose is read. A subrace that grants "Superior Darkvision" 120 beside the species' 60 takes the
 * better one, as the engine does for every sense.
 */
export function darkvisionFeet(features: readonly EngineFeature[], ruleset: RulesetKey): number {
  return resolveSenses(subjectOf(features, 0), { ruleset }).value.darkvision ?? 0;
}

/**
 * The base of the natural armour the species' features give, or null when they give none: the engine's AC over those
 * features alone, read as the base when an `ac_base` effect is what set it. A character's own abilities decide the
 * rest; this is what the AC form seeds a "natural armor" formula with.
 */
export function naturalArmorBase(features: readonly EngineFeature[], ruleset: RulesetKey): number | null {
  const ac = resolveAc(subjectOf(features, 0), { ruleset });
  return ac.reasons.some((r) => r.effect.kind === "ac_base") ? ac.value : null;
}

/**
 * A species' ability score increases as one line: the free text a DM typed
 * ({ description }), or "+2 DEX, +1 INT" for the { dex: 2, int: 1 } map an
 * Open5e import stores.
 */
export function asiToString(asi: Record<string, number | string> | null): string {
  if (!asi) return "";
  if ("description" in asi && typeof asi.description === "string") return asi.description;
  return Object.entries(asi)
    .map(([k, v]) => `+${v} ${k.toUpperCase()}`)
    .join(", ");
}
