/**
 * What every reading pass over library features shares (#1305): the rows a reader is handed, the check that a reading's
 * evidence is the row's own words, and holding two readings against each other. Each pass (`curatedPassives.ts`,
 * `curatedUses.ts`) brings only what its entries may say.
 *
 * Pure: no I/O, relative imports only.
 */
import type { FeatureKind } from "../../src/rules/features/mechanics.types.ts";
import { tiptapToPlainText } from "../../src/lib/tiptap/tiptapText.ts";

/** A library row as the stack returns it. */
export interface FeatureRow {
  id: string;
  kind: FeatureKind;
  name: string;
  source: string | null;
  ruleset: string | null;
  description: string | null;
  mechanics: { passive?: unknown; uses?: unknown; activation?: string; toggle?: { key?: string }; grants?: { spells?: unknown } } | null;
}

export interface SpeciesRow {
  name: string;
  speed: Record<string, number> | null;
  size: string | null;
  features: Record<string, string[]> | null;
  subraces: Array<{ name?: string; features?: Record<string, string[]> }> | null;
}

/** A library item, as the stack returns it (#1305 wave 6). */
export interface ItemRow {
  id: string;
  name: string;
  item_type: string | null;
  rarity: string | null;
  requires_attunement: boolean | null;
  source: string | null;
  ruleset: string | null;
  description: string | null;
  mechanics: { passive?: unknown } | null;
}

/** A row to read, as a worklist gives it: a feature row, or a library item (`kind: "item"`). */
export interface FeatureText {
  id: string;
  kind: FeatureKind | "item";
  name: string;
  source: string;
  ruleset: string | null;
  /** Plain text of the row's description. */
  text: string;
  /** The key of the row's own toggle (Rage), when it has one. */
  toggle: string | null;
  /** How the row is used (`mechanics.activation`), when it says. */
  activation: string | null;
  /** For a trait: the species that lists it, with the speeds and size the species row already holds. */
  species: { name: string; speed: Record<string, number>; size: string | null } | null;
  /** For an item: whether it must be attuned to work (its effects then hold `when.attuned`, else `when.equipped`). Null for a feature row. */
  attunement: boolean | null;
}

export function speciesOfTraits(species: readonly SpeciesRow[]): Map<string, NonNullable<FeatureText["species"]>> {
  const out = new Map<string, NonNullable<FeatureText["species"]>>();
  for (const s of species) {
    const of = (name: string) => ({ name, speed: s.speed ?? {}, size: s.size });
    for (const ids of Object.values(s.features ?? {})) for (const id of ids) out.set(id, of(s.name));
    for (const sub of s.subraces ?? []) {
      for (const ids of Object.values(sub.features ?? {})) for (const id of ids) out.set(id, of(`${s.name} (${sub.name ?? "subrace"})`));
    }
  }
  return out;
}

/** The rows as a reader sees them, in a stable order; rows with no text are left out. */
export function featureTexts(features: readonly FeatureRow[], species: readonly SpeciesRow[]): FeatureText[] {
  const owners = speciesOfTraits(species);
  return features
    .map((f): FeatureText => ({
      id: f.id,
      kind: f.kind,
      name: f.name,
      source: f.source ?? "",
      ruleset: f.ruleset,
      text: tiptapToPlainText(f.description).trim(),
      toggle: f.mechanics?.toggle?.key ?? null,
      activation: f.mechanics?.activation ?? null,
      species: f.kind === "species_trait" ? (owners.get(f.id) ?? null) : null,
      attunement: null,
    }))
    .filter((f) => f.text !== "")
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.source.localeCompare(b.source) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/** Library items as a reader sees them, with their type and rarity ahead of the text. */
export function itemTexts(items: readonly ItemRow[]): FeatureText[] {
  return items
    .map((i): FeatureText => ({
      id: i.id,
      kind: "item",
      name: [i.name, [i.item_type, i.rarity].filter(Boolean).join(", ")].filter(Boolean).join(" — "),
      source: i.source ?? "",
      ruleset: i.ruleset,
      text: tiptapToPlainText(i.description).trim(),
      toggle: null,
      activation: null,
      species: null,
      attunement: i.requires_attunement === true,
    }))
    .filter((i) => i.text !== "")
    .sort((a, b) => a.source.localeCompare(b.source) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

const squash = (s: string): string => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();

/**
 * Evidence is what an entry that writes something rests on: one sentence of the row's own text, word for word. An entry
 * that writes nothing needs none.
 */
export function evidenceFindings(evidence: unknown, writes: boolean, text: string): string[] {
  if (typeof evidence !== "string" || evidence.trim() === "") return writes ? ["evidence: missing"] : [];
  return squash(text).includes(squash(evidence)) ? [] : ["evidence: not found word for word in the row's text"];
}

/**
 * Canonical text of a value, so two readings that say the same thing in another order agree: object keys are sorted, and
 * a list of words (abilities, damage types, conditions, what a save is against) is a set, so it is compared sorted.
 */
export const canon = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) => {
    if (Array.isArray(v)) return v.every((x) => typeof x === "string") ? [...(v as string[])].sort() : v;
    return v !== null && typeof v === "object"
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([x], [y]) => x.localeCompare(y)))
      : v;
  });

export interface CheckReport {
  usable: string[];
  disagree: string[];
  onlyInOne: string[];
  unknownRow: string[];
  findings: Record<string, { a: string[]; b: string[] }>;
}

/** Two readings held against the rows' text and against each other; `settled` is a person's ruling, held to the text alone. */
export function checkReadingsWith<E>(
  a: Readonly<Record<string, E>>,
  b: Readonly<Record<string, E>>,
  rows: ReadonlyMap<string, FeatureText>,
  settled: Readonly<Record<string, E>>,
  findingsFor: (entry: E, row: FeatureText) => string[],
  agree: (a: E, b: E, row: FeatureText) => boolean,
): CheckReport {
  const report: CheckReport = { usable: [], disagree: [], onlyInOne: [], unknownRow: [], findings: {} };
  for (const id of [...new Set([...Object.keys(a), ...Object.keys(b), ...Object.keys(settled)])].sort()) {
    const row = rows.get(id);
    if (row === undefined) {
      report.unknownRow.push(id);
      continue;
    }
    const ruled = settled[id];
    if (ruled !== undefined) {
      const found = findingsFor(ruled, row);
      if (found.length > 0) report.findings[id] = { a: found, b: [] };
      else report.usable.push(id);
      continue;
    }
    const [inA, inB] = [a[id], b[id]];
    if (inA === undefined || inB === undefined) {
      report.onlyInOne.push(id);
      continue;
    }
    const found = { a: findingsFor(inA, row), b: findingsFor(inB, row) };
    if (found.a.length > 0 || found.b.length > 0) report.findings[id] = found;
    else if (!agree(inA, inB, row)) report.disagree.push(id);
    else report.usable.push(id);
  }
  return report;
}

/** A SQL string literal. */
export const quote = (s: string): string => `'${s.replace(/'/g, "''")}'`;
