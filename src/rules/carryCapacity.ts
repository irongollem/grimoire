import type { Species, SpeciesTrait } from "../types/species.types.ts";
import { findSubrace } from "./speciesStats.ts";

/**
 * Carrying capacity (5e: STR x 15, doubled for each size above Medium, halved
 * for Tiny). A trait flagged `carries_as_larger` (Powerful Build and its kin,
 * #1288) counts the character as one size larger for this purpose only. The
 * trait is read, never the species' name: the library names it "Broad Frame",
 * "Giant's Heft" and so on, so no name list can be right.
 */

type CarrySpecies = Pick<Species, "size" | "traits" | "subraces">;

/**
 * Whether a trait's own words say it: named "Powerful Build", or its text says the character counts as one size
 * larger for its carrying capacity. The rule migration 20261128234010 flagged existing traits by, kept here for
 * content that arrives as text (an Open5e import rebuilds every trait from the publisher's words, so a flag set
 * on the stored row would be lost on the next refresh). A DM sets or clears the flag by hand in the species editor.
 */
export function traitTextCarriesAsLarger(name: string, text: string): boolean {
  return name.trim().toLowerCase() === "powerful build"
    || (/one size larger/i.test(text) && /carrying capacity/i.test(text));
}

/** Sizes in order, with the capacity factor of each. Huge is only reachable through the trait. */
const SIZE_FACTORS = [0.5, 1, 1, 2, 4] as const;
const SIZE_STEP: Record<string, number> = { tiny: 0, small: 1, medium: 2, large: 3 };
const MEDIUM_STEP = 2;

/** The trait that makes the character count as one size larger, from the species or its chosen subrace. */
export function carryTrait(species: CarrySpecies | null | undefined, subraceName: string | null | undefined): SpeciesTrait | null {
  if (!species) return null;
  const traits = [...(species.traits ?? []), ...(findSubrace(species, subraceName)?.traits ?? [])];
  return traits.find((t) => t.carries_as_larger === true) ?? null;
}

export function carriesAsLarger(species: CarrySpecies | null | undefined, subraceName: string | null | undefined): boolean {
  return carryTrait(species, subraceName) !== null;
}

/** 1 for Small and Medium, 2 for Large, 4 for a Large that counts as larger, 1/2 for Tiny. */
export function carrySizeFactor(species: CarrySpecies | null | undefined, subraceName: string | null | undefined): number {
  if (!species) return 1;
  const size = findSubrace(species, subraceName)?.size ?? species.size;
  const step = (size ? SIZE_STEP[size] : undefined) ?? MEDIUM_STEP;
  const raised = carriesAsLarger(species, subraceName) ? step + 1 : step;
  return SIZE_FACTORS[raised] ?? 1;
}

/**
 * Effective carry capacity in lbs.
 * override expressions: "*2" is base x2, "+30" is base+30, "-10" is base-10,
 * a bare number is absolute. Empty or unreadable falls back to the STR-based default.
 */
export function carryCapacity(str: number, factor: number, override: string | null | undefined): number {
  const base = str * 15 * factor;
  if (!override?.trim()) return base;
  const s = override.trim();
  const n = parseFloat(s.slice(1));
  if (s.startsWith("*") && !isNaN(n)) return Math.round(base * n);
  if (s.startsWith("+") && !isNaN(n)) return Math.round(base + n);
  if (s.startsWith("-") && !isNaN(n)) return Math.round(base - n);
  const abs = parseFloat(s);
  return !isNaN(abs) ? Math.round(abs) : base;
}
