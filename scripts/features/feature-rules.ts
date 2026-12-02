/**
 * The feature rules passes (#1305): library class features and species traits whose rule is still prose get it as data.
 * Two passes share the commands, picked with --rule:
 *
 *   passive  `mechanics.passive`, what holding the row does to a number (wave 2; brief: scripts/features/READING.md)
 *   uses     `mechanics.uses`, how often the row can be used (wave 3; brief: scripts/features/READING-uses.md)
 *   spells   `mechanics.grants.spells`, the named spells the row gives (wave 4; brief: scripts/features/READING-spells.md)
 *
 *   npm run features:rules -- worklist --rule <passive|uses|spells> --out <file.json> [--all] [--kinds feat,background_feature | --kinds item]
 *       The library rows (`class_features`, kinds feature and species_trait, `user_id is null`) that lack the rule, each
 *       with its plain text. Without --all, only rows whose text names something the pass can write.
 *
 *   npm run features:rules -- check --rule <...> --a <reading.json> --b <reading.json> [--settled <file.json>] [--report <file.json>]
 *       Holds two independent readings against each row's text and against each other.
 *
 *   npm run features:rules -- sql --rule <...> --a <reading.json> --b <reading.json> [--settled <file.json>] --out <body.sql>
 *       The migration body for the entries both readings agree on (or a person settled). Nothing is written to any
 *       database: the migration carries the data, so it reaches production with a push like any other change.
 *
 * `--kinds item` reads `library_items` instead (#1305 wave 6), for the passive pass only: an item's effects hold while it is
 * attuned, or equipped when it needs no attunement.
 *
 * Local stack only: the library is the same shared content everywhere (its row ids match production's).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { resolveServiceTarget, serviceHeaders, type ServiceTarget } from "../lib/dev-stack.ts";
import * as passives from "./curatedPassives.ts";
import * as chargesPass from "./curatedCharges.ts";
import * as spellsPass from "./curatedSpells.ts";
import * as uses from "./curatedUses.ts";
import { FEATURE_KINDS } from "../../src/rules/features/mechanics.types.ts";
import { itemTexts, type ItemRow } from "./libraryRows.ts";
import { featureTexts, type CheckReport, type FeatureRow, type FeatureText, type SpeciesRow } from "./libraryRows.ts";

const PAGE = 1000;

async function readAll<T>(target: ServiceTarget, table: string, query: string): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const response = await fetch(`${target.origin}/rest/v1/${table}?${query}&order=id&limit=${PAGE}&offset=${offset}`, { headers: serviceHeaders(target) });
    if (!response.ok) throw new Error(`Could not read ${table} from ${target.label} (${response.status}).`);
    const page = (await response.json()) as T[];
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}

/**
 * Words a passive rule is stated with. A row whose text has none of them is flavour, an action, a choice or a use per rest:
 * nothing the passive pass can write, so it is not handed to a reader.
 */
export const PASSIVE_WORDS =
  /\b(advantage|disadvantage|resistan|immun|vulnerab|darkvision|blindsight|tremorsense|truesight|see in|speed|armor class|armour class|\bAC\b|hit point maximum|hit points? (?:maximum|increases)|carrying capacity|push, drag|size larger|critical hit|scores? a critical|attack twice|extra attack|saving throws?|bonus to|\+\d|can't be (?:charmed|frightened|poisoned|put to sleep)|magically put to sleep|proficiency bonus)/i;

/** Words a limit on uses is stated with ("once per long rest", "a number of times equal to your proficiency bonus"). */
export const USES_WORDS =
  /(once per|per (?:long|short) rest|until you finish a (?:long|short) rest|number of times equal|regain (?:all )?(?:expended|spent) uses|expended uses|times per day|once you use|you can't use (?:it|this|that feature) again)/i;

/** Words a named spell is given with ("you know the light cantrip", "you can cast misty step"). */
export const SPELL_WORDS =
  /(cantrip|you can cast|you know the|cast the [a-z' ]+ spell|spell once|always (?:have|has) .* prepared|you learn the)/i;

/** Words an item sets or raises an ability score with ("your Strength score is 21", "increases your Constitution score by 2"). */
export const SCORE_WORDS =
  /(strength|dexterity|constitution|intelligence|wisdom|charisma) score|your (strength|dexterity|constitution|intelligence|wisdom|charisma) (is|becomes|changes to|increases)/i;

/** Words an item's charges are stated with ("This wand has 7 charges", "expend 1 of its charges"). */
export const CHARGE_WORDS = /\bcharges?\b/i;

type Rule = "passive" | "uses" | "spells" | "scores" | "charges";

const lacks = (rule: Rule, f: FeatureRow): boolean =>
  rule === "passive" ? f.mechanics?.passive === undefined
  : rule === "uses" ? f.mechanics?.uses === undefined
  : f.mechanics?.grants?.spells === undefined;

/** The rows a pass reads: those still without the rule, and (unless `all`) whose text names something it can write. */
export function worklistOf(rule: Rule, features: readonly FeatureRow[], species: readonly SpeciesRow[], all: boolean): FeatureText[] {
  const lacking = new Set(features.filter((f) => lacks(rule, f)).map((f) => f.id));
  const words = rule === "passive" ? PASSIVE_WORDS : rule === "uses" ? USES_WORDS : SPELL_WORDS;
  return featureTexts(features, species).filter((f) => lacking.has(f.id) && (all || words.test(f.text)));
}

/** The kinds of library row a pass reads: class features and species traits by default (waves 2 to 4); feats and backgrounds' features with --kinds (wave 5). */
const DEFAULT_KINDS = "feature,species_trait";

async function libraryOf(target: ServiceTarget, kinds: string): Promise<{ features: FeatureRow[]; species: SpeciesRow[] }> {
  const valid = kinds.split(",").every((k) => (FEATURE_KINDS as readonly string[]).includes(k));
  if (!valid) throw new Error(`--kinds takes a comma-separated list of ${FEATURE_KINDS.join(", ")}.`);
  const features = await readAll<FeatureRow>(target, "class_features", `select=id,kind,name,source,ruleset,description,mechanics&user_id=is.null&kind=in.(${kinds})`);
  const species = await readAll<SpeciesRow>(target, "library_species", "select=name,speed,size,features,subraces");
  return { features, species };
}

const summary = (report: CheckReport): string =>
  `usable ${report.usable.length} · disagree ${report.disagree.length} · with findings ${Object.keys(report.findings).length} · in one reading only ${report.onlyInOne.length} · no such row ${report.unknownRow.length}`;

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      rule: { type: "string" },
      out: { type: "string" },
      a: { type: "string" },
      b: { type: "string" },
      settled: { type: "string" },
      report: { type: "string" },
      all: { type: "boolean", default: false },
      kinds: { type: "string", default: DEFAULT_KINDS },
    },
  });
  const [command] = positionals;
  const rule = values.rule;
  if (rule !== "passive" && rule !== "uses" && rule !== "spells" && rule !== "scores" && rule !== "charges") throw new Error("Say --rule passive, uses, spells, scores or charges.");
  const items = values.kinds === "item";
  const itemRules: readonly Rule[] = ["passive", "scores", "charges"];
  if (items ? !itemRules.includes(rule) : rule === "scores" || rule === "charges") {
    throw new Error("--kinds item reads --rule passive, scores or charges; scores and charges read only --kinds item.");
  }
  const target = resolveServiceTarget(false);
  const { features, species } = items ? { features: [], species: [] } : await libraryOf(target, values.kinds);
  const itemRows = items ? await readAll<ItemRow & { charges: number | null }>(target, "library_items", "select=id,name,item_type,rarity,requires_attunement,source,ruleset,description,mechanics,charges") : [];
  /** The rows a pass reads, before its own filter: every library item, or every feature row of the kinds asked for. */
  const allTexts = (): FeatureText[] => (items ? itemTexts(itemRows) : featureTexts(features, species));
  const toggles = new Set(features.flatMap((f) => (f.mechanics?.toggle?.key ? [f.mechanics.toggle.key] : [])));

  if (command === "worklist") {
    if (!values.out) throw new Error("worklist needs --out <file.json>.");
    const list = rule === "charges"
      ? itemTexts(itemRows.filter((i) => i.charges === null)).filter((i) => CHARGE_WORDS.test(i.text))
      : rule === "scores"
      ? itemTexts(itemRows).filter((i) => SCORE_WORDS.test(i.text))
      : items
      ? itemTexts(itemRows.filter((i) => i.mechanics?.passive === undefined)).filter((i) => values.all || PASSIVE_WORDS.test(i.text))
      : worklistOf(rule, features, species, values.all);
    writeFileSync(values.out, `${JSON.stringify(list, null, 2)}\n`);
    const traits = list.filter((r) => r.kind === "species_trait").length;
    console.log(`${list.length} rows (${list.length - traits} features, ${traits} species traits) written to ${values.out}.`);
    if (rule === "passive") console.log(`Toggle keys a reading may name: ${[...toggles].sort().join(", ")}`);
    return;
  }

  if (command === "check" || command === "sql") {
    if (!values.a || !values.b) throw new Error(`${command} needs --a <reading.json> and --b <reading.json>.`);
    // Every library row, whatever it holds now: a reading is checked against the row's text, and `sql` only ever writes
    // a row that still lacks the rule.
    const rows = new Map(allTexts().map((r) => [r.id, r]));
    const read = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
    const settledRaw = values.settled ? read(values.settled) : {};
    let report: CheckReport;
    let body: string;
    let written: number;
    if (rule === "charges") {
      const library = await readAll<spellsPass.LibrarySpell>(resolveServiceTarget(false), "library_spells", "select=id,name,ruleset,source");
      const a = read(values.a) as chargesPass.CuratedChargesFile;
      const settled = settledRaw as chargesPass.CuratedChargesFile;
      report = chargesPass.checkReadings(a, read(values.b) as chargesPass.CuratedChargesFile, rows, library, settled);
      const writes = chargesPass.planWrites(report, rows, library, a, settled, read(values.b) as chargesPass.CuratedChargesFile);
      [body, written] = [chargesPass.writesSql(writes), writes.length];
    } else if (rule === "scores") {
      const a = read(values.a) as passives.CuratedPassivesFile;
      const b = read(values.b) as passives.CuratedPassivesFile;
      const settled = settledRaw as passives.CuratedPassivesFile;
      report = passives.checkReadings(a, b, rows, toggles, settled);
      // Only score effects: anything else a reading wrote is a finding, and the row is not used.
      for (const [id, entry] of Object.entries({ ...a, ...b, ...settled })) {
        const extra = passives.scoreFindings(entry);
        if (extra.length === 0) continue;
        const had = report.findings[id];
        report.findings[id] = had === undefined ? { a: extra, b: [] } : { a: [...had.a, ...extra], b: had.b };
        report.usable = report.usable.filter((u) => u !== id);
      }
      const writes = passives.planWrites(report, a, settled);
      [body, written] = [passives.appendScoresSql(writes), writes.length];
    } else if (rule === "passive") {
      const a = read(values.a) as passives.CuratedPassivesFile;
      const settled = settledRaw as passives.CuratedPassivesFile;
      report = passives.checkReadings(a, read(values.b) as passives.CuratedPassivesFile, rows, toggles, settled);
      const writes = passives.planWrites(report, a, settled);
      [body, written] = [passives.writesSql(writes, items ? "library_items" : "class_features"), writes.length];
    } else if (rule === "spells") {
      const library = await readAll<spellsPass.LibrarySpell>(resolveServiceTarget(false), "library_spells", "select=id,name,ruleset,source");
      const a = read(values.a) as spellsPass.CuratedSpellsFile;
      const settled = settledRaw as spellsPass.CuratedSpellsFile;
      report = spellsPass.checkReadings(a, read(values.b) as spellsPass.CuratedSpellsFile, rows, library, settled);
      const writes = spellsPass.planWrites(report, rows, library, a, settled);
      [body, written] = [spellsPass.writesSql(writes), writes.length];
    } else {
      const a = read(values.a) as uses.CuratedUsesFile;
      const settled = settledRaw as uses.CuratedUsesFile;
      report = uses.checkReadings(a, read(values.b) as uses.CuratedUsesFile, rows, settled);
      const writes = uses.planWrites(report, rows, a, settled);
      [body, written] = [uses.writesSql(writes), writes.length];
    }
    console.log(summary(report));
    if (values.report) writeFileSync(values.report, `${JSON.stringify(report, null, 2)}\n`);
    if (command === "sql") {
      if (!values.out) throw new Error("sql needs --out <body.sql>.");
      writeFileSync(values.out, body);
      console.log(`${written} rows gain ${rule === "passive" ? "passive effects" : rule === "uses" ? "uses" : rule === "scores" ? "ability score effects" : rule === "charges" ? "charges" : "granted spells"}; body written to ${values.out}.`);
    }
    return;
  }

  throw new Error('Say "worklist", "check" or "sql".');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Unexpected failure.");
    process.exit(1);
  });
}
