/**
 * One reading of the feature passives pass (#1305 wave 2), and the checks a reading is held to.
 *
 * A reader goes through library class features and species traits that carry no `mechanics.passive` and says, for each,
 * what the row does to a number simply by being held, in the rule engine's own vocabulary (`PassiveEffect`). Two
 * independent readings must pass these checks and agree before an entry is used; nothing is written on one reader's word.
 *
 * Pure: no I/O, relative imports only.
 */
import { parsePassive } from "../../src/rules/features/parsePassive.ts";
import { jsonEqual } from "../../src/lib/library/importBaseline.ts";
import type { PassiveEffect, PassiveEffectKind } from "../../src/systems/dnd5e/engine/effects.types.ts";
import { DAMAGE_TYPES } from "../../src/types/damage.types.ts";
import { SRD_CONDITION_NAMES } from "../../src/types/statBlock.types.ts";

/** A row to read, as the worklist gives it. */
export interface FeatureText {
  id: string;
  kind: "feature" | "species_trait";
  name: string;
  source: string;
  ruleset: string | null;
  /** Plain text of the row's description. */
  text: string;
  /** The key of the row's own toggle (Rage), when it has one. A `when.toggle` may name any toggle a library feature defines. */
  toggle: string | null;
  /** For a trait: the species that lists it, with the speeds and size the species row already holds. */
  species: { name: string; speed: Record<string, number>; size: string | null } | null;
}

export type Verdict = "effects" | "none" | "not_simple";

export interface CuratedPassive {
  /**
   * `effects`: the row does something to a number by being held, and `passive` says all of it.
   * `none`: it does nothing of the kind (flavour, an action, a choice, uses per rest, a spell).
   * `not_simple`: it does, but these shapes cannot say it truthfully.
   */
  verdict: Verdict;
  passive?: PassiveEffect[];
  /** The sentence of the row's text the entry rests on, copied word for word. */
  evidence: string;
  /** A passive rule the text states that these shapes cannot say (no magical sleep, sunlight sensitivity); it stays prose. Never compared. */
  unsaid?: string;
}

export type CuratedPassivesFile = Record<string, CuratedPassive>;

/**
 * The kinds a reading may write: what holding a feature does to a number. Left out: `unlocks` (named per system by hand,
 * wave 1), `condition` and `prompt_save` (what a feature imposes while used, not while held), `note` (prose is what the
 * row already is) and the conditions' own `hp_max_multiply`, `offhand_damage` and `auto_crit_against`.
 */
export const READABLE_KINDS = [
  "d20_mode",
  "d20_bonus",
  "d20_floor",
  "ac_base",
  "ac_bonus",
  "ac_floor",
  "armor_restriction",
  "speed",
  "armor_speed_exempt",
  "size",
  "sense",
  "defense",
  "condition_immunity",
  "hp_max",
  "attacks_per_action",
  "crit_range",
] as const satisfies readonly PassiveEffectKind[];

const READABLE = new Set<string>(READABLE_KINDS);
/** What a save may be "against", as the engine matches it (case-insensitively): a condition, a damage type or magic. */
const AGAINST_WORDS = new Set<string>([...SRD_CONDITION_NAMES.map((c) => c.toLowerCase()), ...DAMAGE_TYPES, "magic"]);

const squash = (s: string): string => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();

/** Every save filter, wherever it sits, for the `against` check. */
function againstLists(effect: PassiveEffect): string[][] {
  if ((effect.kind === "d20_mode" || effect.kind === "d20_bonus" || effect.kind === "d20_floor") && effect.test.roll === "save") {
    return effect.test.against === undefined ? [] : [effect.test.against];
  }
  return [];
}

/** What is wrong with one entry, held against the row it reads. Empty when it is fit to use. */
export function findingsFor(entry: CuratedPassive, row: FeatureText, toggles: ReadonlySet<string>): string[] {
  const out: string[] = [];
  if (!["effects", "none", "not_simple"].includes(entry.verdict)) out.push(`verdict: ${String(entry.verdict)} is not effects, none or not_simple`);
  // Evidence is what an effect rests on; a none or not_simple entry writes nothing, so it needs none.
  if (typeof entry.evidence !== "string" || entry.evidence.trim() === "") {
    if (entry.verdict === "effects") out.push("evidence: missing");
  } else if (!squash(row.text).includes(squash(entry.evidence))) out.push("evidence: not found word for word in the row's text");

  if (entry.verdict !== "effects") {
    if (entry.passive !== undefined && entry.passive.length > 0) out.push(`passive: a ${entry.verdict} entry carries no effects`);
    return out;
  }
  if (!Array.isArray(entry.passive) || entry.passive.length === 0) {
    out.push("passive: an effects entry needs at least one effect");
    return out;
  }
  const errors: string[] = [];
  const parsed = parsePassive(entry.passive, errors);
  out.push(...errors);
  if (parsed !== null && parsed.length !== entry.passive.length) out.push("passive: an effect was dropped by the parser");
  entry.passive.forEach((effect, i) => {
    if (!READABLE.has(effect.kind)) out.push(`passive[${i}].kind: ${effect.kind} is not one a reading may write`);
    if (effect.when?.toggle !== undefined && !toggles.has(effect.when.toggle)) out.push(`passive[${i}].when.toggle: no library feature has the toggle "${effect.when.toggle}"`);
    for (const list of againstLists(effect)) {
      for (const word of list) if (!AGAINST_WORDS.has(word.toLowerCase())) out.push(`passive[${i}].test.against: "${word}" is not a condition, a damage type or magic`);
    }
    // The species row holds its speeds: a trait restating one would count it twice.
    if (effect.kind === "speed" && row.species !== null && effect.op === "add" && effect.mode !== "all" && effect.mode in row.species.speed) {
      const value = effect.value.length === 1 && effect.value[0].kind === "flat" ? effect.value[0].value : null;
      if (value === row.species.speed[effect.mode]) out.push(`passive[${i}]: restates the species' own ${effect.mode} speed (${value} ft), which library_species.speed already holds`);
    }
  });
  return out;
}

/**
 * Canonical text of an effect, so two readings that list the same effects in another order agree. A list of words
 * (abilities, damage types, conditions, what a save is against) is a set, so it is compared sorted.
 */
const canon = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) => {
    if (Array.isArray(v)) return v.every((x) => typeof x === "string") ? [...(v as string[])].sort() : v;
    return v !== null && typeof v === "object"
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([x], [y]) => x.localeCompare(y)))
      : v;
  });

/**
 * Two entries agree when they hold the same effects, in any order. `none` and `not_simple` both write nothing, so they
 * agree with each other. Evidence may differ.
 */
export function agree(a: CuratedPassive, b: CuratedPassive): boolean {
  if (a.verdict !== "effects" || b.verdict !== "effects") return a.verdict !== "effects" && b.verdict !== "effects";
  const left = (a.passive ?? []).map(canon).sort();
  const right = (b.passive ?? []).map(canon).sort();
  return jsonEqual(left, right);
}

export interface CheckReport {
  usable: string[];
  disagree: string[];
  onlyInOne: string[];
  unknownRow: string[];
  findings: Record<string, { a: string[]; b: string[] }>;
}

/** Two readings held against the rows' text and against each other; `settled` is a person's ruling, held to the text alone. */
export function checkReadings(
  a: CuratedPassivesFile,
  b: CuratedPassivesFile,
  rows: ReadonlyMap<string, FeatureText>,
  toggles: ReadonlySet<string>,
  settled: CuratedPassivesFile = {},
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
      const found = findingsFor(ruled, row, toggles);
      if (found.length > 0) report.findings[id] = { a: found, b: [] };
      else report.usable.push(id);
      continue;
    }
    const [inA, inB] = [a[id], b[id]];
    if (inA === undefined || inB === undefined) {
      report.onlyInOne.push(id);
      continue;
    }
    const found = { a: findingsFor(inA, row, toggles), b: findingsFor(inB, row, toggles) };
    if (found.a.length > 0 || found.b.length > 0) report.findings[id] = found;
    else if (!agree(inA, inB)) report.disagree.push(id);
    else report.usable.push(id);
  }
  return report;
}

/** The effects to write: the usable ids whose verdict is `effects`, from the ruling where there is one, else reading `a`. */
export function planWrites(report: CheckReport, a: CuratedPassivesFile, settled: CuratedPassivesFile = {}): { id: string; passive: PassiveEffect[] }[] {
  return report.usable
    .map((id) => settled[id] ?? a[id])
    .flatMap((entry, i) => (entry.verdict === "effects" && entry.passive ? [{ id: report.usable[i], passive: entry.passive }] : []))
    .sort((x, y) => x.id.localeCompare(y.id));
}

const quote = (s: string): string => `'${s.replace(/'/g, "''")}'`;

/**
 * The migration body: each row gains its effects only while it is still a library row with no passive effects of its own,
 * so a row an admin or a DM-facing pass has filled since is left exactly as it is. `provenance.imported` is not moved: the
 * row then differs from what its import last wrote, which keeps a re-import from writing the old mechanics back.
 */
export function writesSql(writes: readonly { id: string; passive: PassiveEffect[] }[]): string {
  if (writes.length === 0) return "-- Nothing to write.\n";
  const values = writes.map((w) => `  (${quote(w.id)}::uuid, ${quote(JSON.stringify(w.passive))}::jsonb)`).join(",\n");
  return `update public.class_features f
   set mechanics = jsonb_set(f.mechanics, '{passive}', v.passive)
  from (values
${values}
  ) as v(id, passive)
 where f.id = v.id
   and f.user_id is null
   and not f.mechanics ? 'passive';
`;
}
