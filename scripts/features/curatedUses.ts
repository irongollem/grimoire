/**
 * One reading of the feature uses pass (#1305 wave 3), and the checks a reading is held to.
 *
 * A reader goes through library class features and species traits whose text limits how often they can be used ("once
 * per long rest", "a number of times equal to your proficiency bonus") but that carry no `mechanics.uses`, and says how
 * many uses there are and when they come back. The pool's key and label are not the reader's: they come from the row's
 * name (`usesKeyOf`), so two readers cannot differ on them and the same feature in both editions shares one key.
 *
 * Pure: no I/O, relative imports only.
 */
import { parseMechanics } from "../../src/rules/features/mechanics.ts";
import { ACTIVATIONS, type Activation, type FeatureUses } from "../../src/rules/features/mechanics.types.ts";
import { canon, checkReadingsWith, evidenceFindings, quote, type CheckReport, type FeatureText } from "./libraryRows.ts";

export type UsesVerdict = "uses" | "none" | "not_simple";

/** What a reader says about the uses: everything in `FeatureUses` but the key and label. */
export type ReadUses = Omit<FeatureUses, "key" | "label" | "free_spell">;

export interface CuratedUses {
  /**
   * `uses`: the row is used a limited number of times and `uses` says how many and when they return.
   * `none`: it has no limit of its own (passive, at will, or it spends another feature's pool).
   * `not_simple`: it has a limit these shapes cannot say truthfully.
   */
  verdict: UsesVerdict;
  uses?: ReadUses;
  /** How the row is used, only where the row does not say already (`FeatureText.activation` is null). */
  activation?: Activation;
  /** The sentence of the row's text the entry rests on, copied word for word. */
  evidence: string;
  unsaid?: string;
}

export type CuratedUsesFile = Record<string, CuratedUses>;

/** The pool key a row's uses are stored under: its name in lowercase words joined by underscores ("Breath Weapon": breath_weapon). */
export function usesKeyOf(name: string): string {
  const words = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
  const key = words.join("_");
  return /^[a-z]/.test(key) ? key : `feature_${key}`;
}

/** The whole `uses` a reading writes onto its row. */
export function usesFor(entry: CuratedUses, row: FeatureText): FeatureUses | null {
  return entry.verdict === "uses" && entry.uses ? { key: usesKeyOf(row.name), label: row.name, ...entry.uses } : null;
}

/** The activation a reading adds: only where the row has none of its own. */
const addedActivation = (entry: CuratedUses, row: FeatureText): Activation | null => (row.activation === null ? (entry.activation ?? null) : null);

export function findingsFor(entry: CuratedUses, row: FeatureText): string[] {
  const out: string[] = [];
  if (!["uses", "none", "not_simple"].includes(entry.verdict)) out.push(`verdict: ${String(entry.verdict)} is not uses, none or not_simple`);
  out.push(...evidenceFindings(entry.evidence, entry.verdict === "uses", row.text));
  if (entry.verdict !== "uses") {
    if (entry.uses !== undefined) out.push(`uses: a ${entry.verdict} entry carries no uses`);
    return out;
  }
  const uses = usesFor(entry, row);
  if (uses === null) return [...out, "uses: a uses entry needs its uses"];
  if (entry.activation !== undefined && !(ACTIVATIONS as readonly string[]).includes(entry.activation)) out.push(`activation: ${entry.activation} is not one of ${ACTIVATIONS.join(", ")}`);
  const activation = addedActivation(entry, row);
  const { errors } = parseMechanics({ uses, ...(activation === null ? {} : { activation }) });
  out.push(...errors);
  return out;
}

/** Two entries agree when they say the same uses (and, where the row has none, the same activation). Nothing written agrees with nothing written. */
export function agree(a: CuratedUses, b: CuratedUses, row: FeatureText): boolean {
  if (a.verdict !== "uses" || b.verdict !== "uses") return a.verdict !== "uses" && b.verdict !== "uses";
  return canon(a.uses) === canon(b.uses) && addedActivation(a, row) === addedActivation(b, row);
}

export function checkReadings(a: CuratedUsesFile, b: CuratedUsesFile, rows: ReadonlyMap<string, FeatureText>, settled: CuratedUsesFile = {}): CheckReport {
  return checkReadingsWith(a, b, rows, settled, findingsFor, agree);
}

export interface UsesWrite {
  id: string;
  uses: FeatureUses;
  activation: Activation | null;
}

/** The uses to write: the usable ids whose verdict is `uses`, from the ruling where there is one, else reading `a`. */
export function planWrites(report: CheckReport, rows: ReadonlyMap<string, FeatureText>, a: CuratedUsesFile, settled: CuratedUsesFile = {}): UsesWrite[] {
  return report.usable
    .flatMap((id): UsesWrite[] => {
      const row = rows.get(id);
      const entry = settled[id] ?? a[id];
      const uses = row === undefined ? null : usesFor(entry, row);
      return row === undefined || uses === null ? [] : [{ id, uses, activation: addedActivation(entry, row) }];
    })
    .sort((x, y) => x.id.localeCompare(y.id));
}

/**
 * The migration body: each row gains its uses (and an activation, where it had none) only while it is still a library
 * row with no uses of its own. `provenance.imported` is not moved, so a re-import keeps them (importBaseline.ts).
 */
export function writesSql(writes: readonly UsesWrite[]): string {
  if (writes.length === 0) return "-- Nothing to write.\n";
  const values = writes
    .map((w) => `  (${quote(w.id)}::uuid, ${quote(JSON.stringify(w.uses))}::jsonb, ${w.activation === null ? "null" : quote(w.activation)})`)
    .join(",\n");
  return `update public.class_features f
   set mechanics = f.mechanics || jsonb_build_object('uses', v.uses)
         || case when v.activation is null or f.mechanics ? 'activation' then '{}'::jsonb else jsonb_build_object('activation', v.activation) end
  from (values
${values}
  ) as v(id, uses, activation)
 where f.id = v.id
   and f.user_id is null
   and not f.mechanics ? 'uses';
`;
}
