/**
 * One reading of the item charges pass (#1403), and the checks a reading is held to.
 *
 * A reader goes through library magic items whose text gives them charges ("This wand has 7 charges", "regains 1d6 + 1
 * expended charges daily at dawn", "expend 1 or more of its charges to cast fireball (5th level)") and writes the three
 * facts as data: the maximum (`library_items.charges`), when and how many come back (`library_items.recharge`) and the
 * spells the item casts for how many charges (`mechanics.spells`). Spell names are resolved to the library spell of the
 * item's edition, as in the spells pass. Two independent readings must agree.
 *
 * Pure: no I/O, relative imports only.
 */
import { canon, checkReadingsWith, evidenceFindings, quote, type CheckReport, type FeatureText } from "./libraryRows.ts";
import { resolveSpell, type LibrarySpell } from "./curatedSpells.ts";

export type ChargesVerdict = "charges" | "none" | "not_simple";

export const RECHARGE_WHENS = ["dawn", "dusk", "short_rest", "long_rest"] as const;

export interface ReadRecharge {
  when: (typeof RECHARGE_WHENS)[number];
  /** "all", a whole number ("3"), or dice ("1d6+1"). */
  regain: string;
  destroy_on_last?: true;
}

export interface ReadItemSpell {
  /** The spell's name as the text writes it; resolved to the library spell of the item's edition. */
  name: string;
  /** Charges one casting spends. For "1 or more charges, +1 level each", the cost at its lowest level. */
  cost: number;
  /** The level it is cast at, when the text names one ("fireball (5th level)"). */
  level?: number;
  /** True when each charge beyond `cost` raises the level by one ("increase the spell's level by one for each additional charge you expend"). */
  upcast?: true;
}

export interface CuratedCharges {
  verdict: ChargesVerdict;
  charges?: { max: number; recharge?: ReadRecharge; spells?: ReadItemSpell[] };
  evidence: string;
  unsaid?: string;
}

export type CuratedChargesFile = Record<string, CuratedCharges>;

const DICE = /^\d+d\d+([+-]\d+)?$/;
const isWhole = (n: unknown, min: number, max: number): n is number => typeof n === "number" && Number.isInteger(n) && n >= min && n <= max;

export function findingsFor(entry: CuratedCharges, row: FeatureText, spells: readonly LibrarySpell[]): string[] {
  const out: string[] = [];
  if (!["charges", "none", "not_simple"].includes(entry.verdict)) out.push(`verdict: ${String(entry.verdict)} is not charges, none or not_simple`);
  out.push(...evidenceFindings(entry.evidence, entry.verdict === "charges", row.text));
  if (entry.verdict !== "charges") {
    if (entry.charges !== undefined) out.push(`charges: a ${entry.verdict} entry carries no charges`);
    return out;
  }
  const c = entry.charges;
  if (c === undefined) return [...out, "charges: a charges entry needs them"];
  if (!isWhole(c.max, 1, 100)) out.push("charges.max: a whole number from 1 to 100");
  if (c.recharge !== undefined) {
    if (!(RECHARGE_WHENS as readonly string[]).includes(c.recharge.when)) out.push(`charges.recharge.when: ${String(c.recharge.when)} is not ${RECHARGE_WHENS.join(", ")}`);
    const regain = c.recharge.regain.replace(/\s+/g, "");
    if (regain !== "all" && !/^\d+$/.test(regain) && !DICE.test(regain)) out.push(`charges.recharge.regain: "${c.recharge.regain}" is not all, a number or dice`);
  }
  (c.spells ?? []).forEach((s, i) => {
    if (resolveSpell(s.name, row, spells) === null) out.push(`charges.spells[${i}]: "${s.name}" is no library spell of the item's edition (${row.ruleset ?? "2014"})`);
    if (!isWhole(s.cost, 0, 100)) out.push(`charges.spells[${i}].cost: a whole number from 0`);
    if (s.level !== undefined && !isWhole(s.level, 0, 9)) out.push(`charges.spells[${i}].level: 0 to 9`);
    if (s.upcast !== undefined && s.upcast !== true) out.push(`charges.spells[${i}].upcast: true, or leave it out`);
  });
  return out;
}

/**
 * The facts, normalised for comparing: dice without spaces, spell names lowercased, spells in any order. Whether the last
 * charge can destroy the item is left out: readers split on "becomes nonmagical", and that alone should not throw away an
 * item's charges. It is written only where both readings set it (`planWrites`).
 */
const facts = (e: CuratedCharges) => {
  const c = e.charges;
  if (c === undefined) return null;
  return {
    max: c.max,
    recharge: c.recharge === undefined ? null : { when: c.recharge.when, regain: c.recharge.regain.replace(/\s+/g, "") },
    spells: (c.spells ?? []).map((s) => canon({ ...s, name: s.name.toLowerCase().trim() })).sort(),
  };
};

export function agree(a: CuratedCharges, b: CuratedCharges): boolean {
  if (a.verdict !== "charges" || b.verdict !== "charges") return a.verdict !== "charges" && b.verdict !== "charges";
  return canon(facts(a)) === canon(facts(b));
}

export function checkReadings(a: CuratedChargesFile, b: CuratedChargesFile, rows: ReadonlyMap<string, FeatureText>, spells: readonly LibrarySpell[], settled: CuratedChargesFile = {}): CheckReport {
  return checkReadingsWith(a, b, rows, settled, (entry, row) => findingsFor(entry, row, spells), agree);
}

export interface ChargesWrite {
  id: string;
  max: number;
  recharge: ReadRecharge | null;
  spells: { spell_id: string; cost: number; level?: number; upcast?: true }[];
}

export function planWrites(
  report: CheckReport,
  rows: ReadonlyMap<string, FeatureText>,
  spells: readonly LibrarySpell[],
  a: CuratedChargesFile,
  settled: CuratedChargesFile = {},
  b: CuratedChargesFile = {},
): ChargesWrite[] {
  return report.usable
    .flatMap((id): ChargesWrite[] => {
      const row = rows.get(id);
      const entry = settled[id] ?? a[id];
      if (row === undefined || entry.verdict !== "charges" || entry.charges === undefined) return [];
      const c = entry.charges;
      const resolved = (c.spells ?? []).flatMap((s) => {
        const found = resolveSpell(s.name, row, spells);
        return found === null ? [] : [{ spell_id: found.id, cost: s.cost, ...(s.level === undefined ? {} : { level: s.level }), ...(s.upcast === true ? { upcast: true as const } : {}) }];
      });
      // Destroyed on the last charge only where every reading said so (a ruling is one reading).
      const other = settled[id] === undefined ? b[id] : undefined;
      const destroy = c.recharge?.destroy_on_last === true && (other === undefined || other.charges?.recharge?.destroy_on_last === true);
      const recharge = c.recharge === undefined ? null : { when: c.recharge.when, regain: c.recharge.regain.replace(/\s+/g, ""), ...(destroy ? { destroy_on_last: true as const } : {}) };
      return [{ id, max: c.max, recharge, spells: resolved }];
    })
    .sort((x, y) => x.id.localeCompare(y.id));
}

/**
 * The migration body: an item gains its charges, recharge and spells only while it has no charges of its own (nobody has
 * filled it since), and its other rules are kept. `provenance.imported` is not moved.
 */
export function writesSql(writes: readonly ChargesWrite[]): string {
  if (writes.length === 0) return "-- Nothing to write.\n";
  const values = writes
    .map((w) => `  (${quote(w.id)}, ${w.max}, ${w.recharge === null ? "null" : `${quote(JSON.stringify(w.recharge))}::jsonb`}, ${quote(JSON.stringify(w.spells))}::jsonb)`)
    .join(",\n");
  return `update public.library_items f
   set charges = v.max,
       recharge = v.recharge,
       mechanics = case when jsonb_array_length(v.spells) = 0 then coalesce(f.mechanics, '{}'::jsonb)
                        else coalesce(f.mechanics, '{}'::jsonb) || jsonb_build_object('spells', v.spells) end
  from (values
${values}
  ) as v(id, max, recharge, spells)
 where f.id = v.id
   and f.charges is null;
`;
}
