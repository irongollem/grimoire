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
import { canon, checkReadingsWith, evidenceFindings, quote, type CheckReport, type FeatureText } from "./libraryRows.ts";

export type { CheckReport, FeatureText } from "./libraryRows.ts";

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
  "ability_score",
  "attacks_per_action",
  "crit_range",
] as const satisfies readonly PassiveEffectKind[];

const READABLE = new Set<string>(READABLE_KINDS);
/** What a save may be "against", as the engine matches it (case-insensitively): a condition, a damage type or magic. */
const AGAINST_WORDS = new Set<string>([...SRD_CONDITION_NAMES.map((c) => c.toLowerCase()), ...DAMAGE_TYPES, "magic"]);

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
  out.push(...evidenceFindings(entry.evidence, entry.verdict === "effects", row.text));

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
    // An item works only while it is worn or wielded, and attuned when it asks for it: an effect without that gate would
    // act from the backpack.
    if (row.kind === "item") {
      const gate = row.attunement === true ? "attuned" : "equipped";
      if (effect.when?.[gate] !== true) out.push(`passive[${i}].when.${gate}: an item's effect holds only while it is ${gate}`);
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
 * Two entries agree when they hold the same effects, in any order. `none` and `not_simple` both write nothing, so they
 * agree with each other. Evidence may differ.
 */
export function agree(a: CuratedPassive, b: CuratedPassive): boolean {
  if (a.verdict !== "effects" || b.verdict !== "effects") return a.verdict !== "effects" && b.verdict !== "effects";
  const left = [...new Set((a.passive ?? []).flatMap(atoms).map(canon))].sort();
  const right = [...new Set((b.passive ?? []).flatMap(atoms).map(canon))].sort();
  return jsonEqual(left, right);
}

/** One list of words per effect, split one word at a time: the engine treats a list as "any of these". */
const SPLITTABLE: readonly [PassiveEffectKind, readonly string[]][] = [
  ["defense", ["damage_types"]],
  ["condition_immunity", ["conditions"]],
];

/**
 * An effect as the single facts it states, for comparing two readings only (what is written is reading `a` as it is):
 * "advantage on Persuasion and Intimidation checks" is the same rule written as one effect with two skills or as two
 * effects with one each, since a roll is made with one skill, one ability, against what it resists. A test's words
 * (skills, abilities, what a save is against) and a defense's damage types or an immunity's conditions are split.
 */
function atoms(effect: PassiveEffect): PassiveEffect[] {
  if (effect.kind === "d20_mode" || effect.kind === "d20_bonus" || effect.kind === "d20_floor") {
    const test = effect.test as Record<string, unknown>;
    for (const key of ["skills", "abilities", "against"]) {
      const list = test[key];
      if (Array.isArray(list) && list.length > 1) {
        return list.flatMap((word) => atoms({ ...effect, test: { ...test, [key]: [word] } } as PassiveEffect));
      }
    }
    return [effect];
  }
  for (const [kind, keys] of SPLITTABLE) {
    if (effect.kind !== kind) continue;
    const record = effect as unknown as Record<string, unknown>;
    for (const key of keys) {
      const list = record[key];
      // "all" with exceptions is one fact, not a list to split.
      if (Array.isArray(list) && list.length > 1 && record.except === undefined) {
        return list.map((word) => ({ ...record, [key]: [word] }) as unknown as PassiveEffect);
      }
    }
  }
  return [effect];
}

/** Two readings held against the rows' text and against each other; `settled` is a person's ruling, held to the text alone. */
export function checkReadings(
  a: CuratedPassivesFile,
  b: CuratedPassivesFile,
  rows: ReadonlyMap<string, FeatureText>,
  toggles: ReadonlySet<string>,
  settled: CuratedPassivesFile = {},
): CheckReport {
  return checkReadingsWith(a, b, rows, settled, (entry, row) => findingsFor(entry, row, toggles), agree);
}

/** The effects to write: the usable ids whose verdict is `effects`, from the ruling where there is one, else reading `a`. */
export function planWrites(report: CheckReport, a: CuratedPassivesFile, settled: CuratedPassivesFile = {}): { id: string; passive: PassiveEffect[] }[] {
  return report.usable
    .map((id) => settled[id] ?? a[id])
    .flatMap((entry, i) => (entry.verdict === "effects" && entry.passive ? [{ id: report.usable[i], passive: entry.passive }] : []))
    .sort((x, y) => x.id.localeCompare(y.id));
}

/**
 * The migration body: each row gains its effects only while it is still a library row with no passive effects of its own,
 * so a row an admin or a DM-facing pass has filled since is left exactly as it is. `provenance.imported` is not moved: the
 * row then differs from what its import last wrote, which keeps a re-import from writing the old mechanics back.
 */
export function writesSql(writes: readonly { id: string; passive: PassiveEffect[] }[], table: "class_features" | "library_items" = "class_features"): string {
  if (writes.length === 0) return "-- Nothing to write.\n";
  // class_features ids are uuids; library_items ids are text.
  const cast = table === "class_features" ? "::uuid" : "";
  const values = writes.map((w) => `  (${quote(w.id)}${cast}, ${quote(JSON.stringify(w.passive))}::jsonb)`).join(",\n");
  return `update public.${table} f
   set mechanics = jsonb_set(coalesce(f.mechanics, '{}'::jsonb), '{passive}', v.passive)
  from (values
${values}
  ) as v(id, passive)
 where f.id = v.id${table === "class_features" ? "\n   and f.user_id is null" : ""}
   and not coalesce(f.mechanics ? 'passive', false);
`;
}

/**
 * The ability score pass (#1305 wave 6b): an item that sets or raises a score may already carry other effects (wave 6a), so
 * its score effects are appended to them rather than written into an empty list. A reading here may hold only
 * `ability_score` effects; an item that already has one is left as it is.
 */
export function scoreFindings(entry: CuratedPassive): string[] {
  if (entry.verdict !== "effects") return [];
  return (entry.passive ?? []).flatMap((effect, i) => (effect.kind === "ability_score" ? [] : [`passive[${i}].kind: the score pass writes only ability_score effects, not ${effect.kind}`]));
}

export function appendScoresSql(writes: readonly { id: string; passive: PassiveEffect[] }[]): string {
  if (writes.length === 0) return "-- Nothing to write.\n";
  const values = writes.map((w) => `  (${quote(w.id)}, ${quote(JSON.stringify(w.passive))}::jsonb)`).join(",\n");
  return `update public.library_items f
   set mechanics = jsonb_set(coalesce(f.mechanics, '{}'::jsonb), '{passive}',
         (case when jsonb_typeof(f.mechanics -> 'passive') = 'array' then f.mechanics -> 'passive' else '[]'::jsonb end) || v.passive)
  from (values
${values}
  ) as v(id, passive)
 where f.id = v.id
   and not coalesce(f.mechanics -> 'passive' @> '[{"kind":"ability_score"}]'::jsonb, false);
`;
}
