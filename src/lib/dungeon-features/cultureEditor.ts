// The name-culture editor's rules (#1449): which patterns a culture can switch on,
// what makes its parts valid, and where it is the default. Pure.
//
// A culture is a roll table with non-null `name_patterns`; each entry is a part
// (`label` = text, `slot`, `concept`). It has no die, so its entries are weighted 1
// and never go through range validation. A table is a culture or not from the day
// it is made: turning an ordinary table into one (or back) is not offered, because
// its entries would need slots and concepts it never had.

import type { NamePatternId } from "@/lib/names/types";
import { BIOMES } from "@/lib/names/biome";
import { ERAS } from "@/lib/names/eras";
import { HUMAN_GRID } from "@/lib/names/defaults";
import { canBuild } from "@/lib/names/patterns";
import type { NamePartSlot, RollTableEntry } from "@/types/rollTable.types";

/** A table is a culture when it has name patterns; a culture is built from, never rolled, placed, linked or asked about. */
export const isCultureTable = (table: { name_patterns?: readonly string[] | null }): boolean => table.name_patterns != null;

/** The tables a list may offer to roll, place or link: cultures left out (#1449). */
export function withoutCultures<T extends { name_patterns?: readonly string[] | null }>(tables: readonly T[]): T[] {
  return tables.filter((t) => !isCultureTable(t));
}

/** Every pattern a culture may switch on, in the order the chips show, with its readable label. */
export const CULTURE_PATTERNS: ReadonlyArray<{ id: NamePatternId; label: string }> = [
  { id: "family", label: "Start + End · family" },
  { id: "given_short", label: "Start · given, short" },
  { id: "given_compound", label: "Start + End · given" },
  { id: "given_family", label: "Start · given + family" },
  { id: "compound_given_family", label: "Start + End · given + family" },
  { id: "compound_given_house", label: "Start + End · given + house" },
];

/** What a new culture starts with. */
export const DEFAULT_CULTURE_PATTERNS: readonly NamePatternId[] = ["family", "given_short"];

export const LAST_PATTERN_NOTE = "A culture needs at least one pattern.";

/** The patterns after pressing one: the last one on cannot be turned off, and `refused` says so. */
export function togglePattern(
  current: readonly string[],
  id: NamePatternId,
): { patterns: string[]; refused: boolean } {
  if (!current.includes(id)) {
    // Keep the chips' order, not the order they were pressed.
    return { patterns: CULTURE_PATTERNS.map((p) => p.id).filter((p) => p === id || current.includes(p)), refused: false };
  }
  if (current.length === 1) return { patterns: [...current], refused: true };
  return { patterns: current.filter((p) => p !== id), refused: false };
}

/** The patterns that are on but have no parts to build with: a compound needs both a start and an end. */
export function unbuildablePatterns(patterns: readonly string[], entries: readonly RollTableEntry[]): NamePatternId[] {
  const parts = entries.flatMap((e) => (e.slot ? [{ text: e.label, slot: e.slot, concept: e.concept ?? "" }] : []));
  const culture = { id: "", name: "", patterns: [], parts };
  return CULTURE_PATTERNS.map((p) => p.id).filter((id) => patterns.includes(id) && !canBuild(culture, id));
}

/** A blank part in a slot, ready to be typed into. */
export function newPart(slot: NamePartSlot): RollTableEntry {
  return { id: crypto.randomUUID(), min: 1, max: 1, weight: 1, label: "", slot, concept: "", encounter_id: null, notes: null };
}

/** What is wrong with one part, or null. */
export function partProblem(entry: Pick<RollTableEntry, "label" | "concept">): string | null {
  if (entry.label.trim() === "") return "Every part needs its text.";
  if ((entry.concept ?? "").trim() === "") return `"${entry.label.trim()}" needs a concept: what the part means.`;
  return null;
}

/** The first thing that blocks saving a culture, or null. */
export function cultureProblem(patterns: readonly string[], entries: readonly RollTableEntry[]): string | null {
  if (patterns.length === 0) return LAST_PATTERN_NOTE;
  for (const e of entries) {
    const problem = partProblem(e);
    if (problem) return problem;
  }
  return null;
}

/** The entries as the table stores them: text and concept trimmed, weight 1 (a culture has no die). */
export function tidyParts(entries: readonly RollTableEntry[]): RollTableEntry[] {
  return entries.map((e) => ({ ...e, label: e.label.trim(), concept: (e.concept ?? "").trim(), weight: 1, min: 1, max: 1 }));
}

const capitalise = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** "Biome · Era → this culture" rows: where the culture is the default for a human. Empty for a culture no grid cell names. */
export function defaultRows(cultureId: string): string[] {
  const rows: string[] = [];
  for (const biome of BIOMES) {
    const eras = ERAS.filter((_, i) => HUMAN_GRID[biome][i] === cultureId);
    if (eras.length === 0) continue;
    const era = eras.length === ERAS.length ? "every era" : eras.map(capitalise).join(", ");
    rows.push(`${capitalise(biome)} · ${era}`);
  }
  return rows;
}
