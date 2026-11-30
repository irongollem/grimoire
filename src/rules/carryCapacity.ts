import type { RulesetKey } from "../types/ruleset.types.ts";
import type { SpeciesSize } from "../types/species.types.ts";
import type { EngineFeature, SizeCategory } from "../systems/dnd5e/engine/subject.types.ts";
import { resolveCarrySize } from "../systems/dnd5e/engine/resolve.ts";
import { subjectOf } from "./features/classEngine.ts";

/**
 * Carrying capacity (5e: STR x 15, doubled for each size above Medium, halved for Tiny). A feature that counts the
 * character as larger for carrying (Powerful Build and its kin, #1288) says so as a `size` effect with purpose carry
 * in its `mechanics.passive`, and the engine's `resolveCarrySize` raises the size. Nothing here reads a trait's name or
 * words: the library names it "Broad Frame", "Giant's Heft" and so on, and a homebrew species names it whatever it likes.
 */

/** The capacity factor of each size: one doubling per category above Medium, a half for Tiny. */
const SIZE_FACTORS: Record<SizeCategory, number> = { tiny: 0.5, small: 1, medium: 1, large: 2, huge: 4, gargantuan: 8 };

/** The size a character counts as for carrying: its own, raised by every `size` effect its features carry. */
export function carrySize(
  baseSize: SpeciesSize | null | undefined,
  features: readonly EngineFeature[],
  ruleset: RulesetKey,
) {
  return resolveCarrySize(subjectOf(features, 0, 1, { size: baseSize ?? "medium" }), { ruleset });
}

/** 1 for Small and Medium, 2 for Large, 4 for a Large that counts as larger, 1/2 for Tiny. */
export function carrySizeFactor(
  baseSize: SpeciesSize | null | undefined,
  features: readonly EngineFeature[],
  ruleset: RulesetKey,
): number {
  return SIZE_FACTORS[carrySize(baseSize, features, ruleset).value];
}

/** The name of the feature that raises the size ("Powerful Build"), for the line that explains the capacity; null when none does. */
export function carryTraitName(
  baseSize: SpeciesSize | null | undefined,
  features: readonly EngineFeature[],
  ruleset: RulesetKey,
): string | null {
  return carrySize(baseSize, features, ruleset).reasons[0]?.source.label ?? null;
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
