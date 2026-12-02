/**
 * One reading of the feature spells pass (#1305 wave 4), and the checks a reading is held to.
 *
 * A reader goes through library class features and species traits whose text gives a named spell outright ("you know the
 * Thaumaturgy cantrip", "starting at 3rd level, you can cast Misty Step once without a spell slot") but carry no
 * `mechanics.grants.spells`, and lists the spells by name. The ids are not the reader's: a name is resolved to the library
 * spell of the row's own edition (`resolveSpell`), so a misspelt or unknown name fails the check instead of granting
 * nothing.
 *
 * Pure: no I/O, relative imports only.
 */
import { parseMechanics } from "../../src/rules/features/mechanics.ts";
import type { FeatureSpellGrant } from "../../src/rules/features/mechanics.types.ts";
import { canon, checkReadingsWith, evidenceFindings, quote, type CheckReport, type FeatureText } from "./libraryRows.ts";

export type SpellsVerdict = "spells" | "none" | "not_simple";

/** A spell as a reader names it: everything in `FeatureSpellGrant` but the id, which comes from the name. */
export type ReadSpell = Omit<FeatureSpellGrant, "spell_id"> & { name: string };

export interface CuratedSpells {
  /**
   * `spells`: the row gives these named spells outright, and `spells` lists every one.
   * `none`: it gives no named spell (a choice from a list, a spell slot, a spellcasting feature, a spell it only changes).
   * `not_simple`: it gives named spells in a way these shapes cannot say.
   */
  verdict: SpellsVerdict;
  spells?: ReadSpell[];
  evidence: string;
  unsaid?: string;
}

export type CuratedSpellsFile = Record<string, CuratedSpells>;

/** A library spell, as the resolver needs it. */
export interface LibrarySpell {
  id: string;
  name: string;
  ruleset: string | null;
  source: string | null;
}

const nameKey = (s: string): string => s.toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();

/**
 * The library spell a name means for a row: same name, the row's edition. Of several (one per book), the SRD's; with no
 * SRD one, the only one there is. Anything else is unresolved, and the entry fails.
 */
export function resolveSpell(name: string, row: FeatureText, spells: readonly LibrarySpell[]): LibrarySpell | null {
  const ruleset = row.ruleset ?? "2014";
  const named = spells.filter((s) => nameKey(s.name) === nameKey(name) && (s.ruleset ?? "2014") === ruleset);
  const srd = named.filter((s) => s.source === "srd-2014" || s.source === "srd-2024");
  if (srd.length === 1) return srd[0];
  return named.length === 1 ? named[0] : null;
}

/** The whole grants a reading writes onto its row, or the names that would not resolve. */
export function grantsFor(entry: CuratedSpells, row: FeatureText, spells: readonly LibrarySpell[]): { grants: FeatureSpellGrant[]; unresolved: string[] } {
  const grants: FeatureSpellGrant[] = [];
  const unresolved: string[] = [];
  for (const read of entry.verdict === "spells" ? (entry.spells ?? []) : []) {
    const found = resolveSpell(read.name, row, spells);
    if (found === null) {
      unresolved.push(read.name);
      continue;
    }
    const { name: _name, ...rest } = read;
    grants.push({ spell_id: found.id, ...rest });
  }
  return { grants, unresolved };
}

export function findingsFor(entry: CuratedSpells, row: FeatureText, spells: readonly LibrarySpell[]): string[] {
  const out: string[] = [];
  if (!["spells", "none", "not_simple"].includes(entry.verdict)) out.push(`verdict: ${String(entry.verdict)} is not spells, none or not_simple`);
  out.push(...evidenceFindings(entry.evidence, entry.verdict === "spells", row.text));
  if (entry.verdict !== "spells") {
    if (entry.spells !== undefined && entry.spells.length > 0) out.push(`spells: a ${entry.verdict} entry carries no spells`);
    return out;
  }
  if (!Array.isArray(entry.spells) || entry.spells.length === 0) return [...out, "spells: a spells entry needs at least one spell"];
  const { grants, unresolved } = grantsFor(entry, row, spells);
  for (const name of unresolved) out.push(`spells: "${name}" is no library spell of the row's edition (${row.ruleset ?? "2014"})`);
  const { errors } = parseMechanics({ grants: { spells: grants } });
  out.push(...errors);
  return out;
}

/** Two entries agree when they grant the same spells the same way, in any order. Nothing written agrees with nothing written. */
export function agree(a: CuratedSpells, b: CuratedSpells): boolean {
  if (a.verdict !== "spells" || b.verdict !== "spells") return a.verdict !== "spells" && b.verdict !== "spells";
  const key = (e: CuratedSpells) => (e.spells ?? []).map((s) => canon({ ...s, name: nameKey(s.name) })).sort();
  return canon(key(a)) === canon(key(b));
}

export function checkReadings(a: CuratedSpellsFile, b: CuratedSpellsFile, rows: ReadonlyMap<string, FeatureText>, spells: readonly LibrarySpell[], settled: CuratedSpellsFile = {}): CheckReport {
  return checkReadingsWith(a, b, rows, settled, (entry, row) => findingsFor(entry, row, spells), agree);
}

export function planWrites(report: CheckReport, rows: ReadonlyMap<string, FeatureText>, spells: readonly LibrarySpell[], a: CuratedSpellsFile, settled: CuratedSpellsFile = {}): { id: string; grants: FeatureSpellGrant[] }[] {
  return report.usable
    .flatMap((id) => {
      const row = rows.get(id);
      const entry = settled[id] ?? a[id];
      if (row === undefined || entry.verdict !== "spells") return [];
      const { grants } = grantsFor(entry, row, spells);
      return grants.length > 0 ? [{ id, grants }] : [];
    })
    .sort((x, y) => x.id.localeCompare(y.id));
}

/**
 * The migration body: each row gains `grants.spells` only while it is a library row with no spell grants of its own; its
 * other grants are kept. The row's own resync trigger then gives the spells to everyone who holds it.
 * `provenance.imported` is not moved, so a re-import keeps them (importBaseline.ts).
 */
export function writesSql(writes: readonly { id: string; grants: FeatureSpellGrant[] }[]): string {
  if (writes.length === 0) return "-- Nothing to write.\n";
  const values = writes.map((w) => `  (${quote(w.id)}::uuid, ${quote(JSON.stringify(w.grants))}::jsonb)`).join(",\n");
  return `update public.class_features f
   set mechanics = jsonb_set(f.mechanics, '{grants}', coalesce(f.mechanics -> 'grants', '{}'::jsonb) || jsonb_build_object('spells', v.spells))
  from (values
${values}
  ) as v(id, spells)
 where f.id = v.id
   and f.user_id is null
   and not coalesce(f.mechanics -> 'grants' ? 'spells', false);
`;
}
