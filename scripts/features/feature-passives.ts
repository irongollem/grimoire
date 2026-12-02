/**
 * The feature passives pass (#1305 wave 2): library class features and species traits whose rule is still prose get it
 * as `mechanics.passive`, the data the rule engine applies. Three commands:
 *
 *   npm run features:passives -- worklist --out <file.json> [--all]
 *       The library rows (`class_features`, kinds feature and species_trait, `user_id is null`) with no passive effects,
 *       each with its plain text, its toggle key and, for a trait, the species' own speeds and size. Without --all,
 *       only rows whose text names something a passive effect can say (a sense, a speed, a resistance, advantage, AC,
 *       hit points, a critical hit...): the rest is flavour, actions and uses per rest, which this wave does not read.
 *
 *   npm run features:passives -- check --a <reading.json> --b <reading.json> [--settled <file.json>] [--report <file.json>]
 *       Holds two independent readings against each row's text and against each other (`curatedPassives.ts`).
 *
 *   npm run features:passives -- sql --a <reading.json> --b <reading.json> [--settled <file.json>] --out <body.sql>
 *       The migration body for the entries both readings agree on (or a person settled). Nothing is written to any
 *       database: the migration carries the data, so it reaches production with a push like any other change.
 *
 * Local stack only: the library is the same shared content everywhere (its row ids match production's).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { resolveServiceTarget, serviceHeaders, type ServiceTarget } from "../lib/dev-stack.ts";
import { tiptapToPlainText } from "../../src/lib/tiptap/tiptapText.ts";
import { checkReadings, planWrites, writesSql, type CuratedPassivesFile, type FeatureText } from "./curatedPassives.ts";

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

interface FeatureRow {
  id: string;
  kind: "feature" | "species_trait";
  name: string;
  source: string | null;
  ruleset: string | null;
  description: string | null;
  mechanics: { passive?: unknown; toggle?: { key?: string } } | null;
}

interface SpeciesRow {
  name: string;
  speed: Record<string, number> | null;
  size: string | null;
  features: Record<string, string[]> | null;
  subraces: Array<{ name?: string; features?: Record<string, string[]> }> | null;
}

/**
 * Words a passive rule is stated with. A row whose text has none of them is flavour, an action, a choice or a use per rest:
 * nothing this wave can write, so it is not handed to a reader.
 */
export const MECHANICAL_WORDS =
  /\b(advantage|disadvantage|resistan|immun|vulnerab|darkvision|blindsight|tremorsense|truesight|see in|speed|armor class|armour class|\bAC\b|hit point maximum|hit points? (?:maximum|increases)|carrying capacity|push, drag|size larger|critical hit|scores? a critical|attack twice|extra attack|saving throws?|bonus to|\+\d|can't be (?:charmed|frightened|poisoned|put to sleep)|magically put to sleep|proficiency bonus)/i;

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

export function worklistOf(features: readonly FeatureRow[], species: readonly SpeciesRow[], all: boolean): FeatureText[] {
  const owners = speciesOfTraits(species);
  return features
    .filter((f) => f.mechanics?.passive === undefined)
    .map((f): FeatureText => ({
      id: f.id,
      kind: f.kind,
      name: f.name,
      source: f.source ?? "",
      ruleset: f.ruleset,
      text: tiptapToPlainText(f.description).trim(),
      toggle: f.mechanics?.toggle?.key ?? null,
      species: f.kind === "species_trait" ? (owners.get(f.id) ?? null) : null,
    }))
    .filter((f) => f.text !== "" && (all || MECHANICAL_WORDS.test(f.text)))
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.source.localeCompare(b.source) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

async function rowsOf(target: ServiceTarget, all: boolean): Promise<{ rows: FeatureText[]; toggles: Set<string> }> {
  const features = await readAll<FeatureRow>(target, "class_features", "select=id,kind,name,source,ruleset,description,mechanics&user_id=is.null&kind=in.(feature,species_trait)");
  const species = await readAll<SpeciesRow>(target, "library_species", "select=name,speed,size,features,subraces");
  const toggles = new Set(features.flatMap((f) => (f.mechanics?.toggle?.key ? [f.mechanics.toggle.key] : [])));
  return { rows: worklistOf(features, species, all), toggles };
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: "string" },
      a: { type: "string" },
      b: { type: "string" },
      settled: { type: "string" },
      report: { type: "string" },
      all: { type: "boolean", default: false },
    },
  });
  const [command] = positionals;
  const target = resolveServiceTarget(false);
  const read = (path: string) => JSON.parse(readFileSync(path, "utf8")) as CuratedPassivesFile;

  if (command === "worklist") {
    if (!values.out) throw new Error("worklist needs --out <file.json>.");
    const { rows: list, toggles } = await rowsOf(target, values.all);
    writeFileSync(values.out, `${JSON.stringify(list, null, 2)}\n`);
    const traits = list.filter((r) => r.kind === "species_trait").length;
    console.log(`${list.length} rows (${list.length - traits} features, ${traits} species traits) written to ${values.out}.`);
    console.log(`Toggle keys a reading may name: ${[...toggles].sort().join(", ")}`);
    return;
  }

  if (command === "check" || command === "sql") {
    if (!values.a || !values.b) throw new Error(`${command} needs --a <reading.json> and --b <reading.json>.`);
    // Every library row, so a reading of a row the default filter leaves out is still checked against its text.
    const { rows: list, toggles } = await rowsOf(target, true);
    const rows = new Map(list.map((r) => [r.id, r]));
    const a = read(values.a);
    const settled = values.settled ? read(values.settled) : {};
    const report = checkReadings(a, read(values.b), rows, toggles, settled);
    console.log(`usable ${report.usable.length} · disagree ${report.disagree.length} · with findings ${Object.keys(report.findings).length} · in one reading only ${report.onlyInOne.length} · no such row ${report.unknownRow.length}`);
    if (values.report) writeFileSync(values.report, `${JSON.stringify(report, null, 2)}\n`);
    if (command === "sql") {
      if (!values.out) throw new Error("sql needs --out <body.sql>.");
      const writes = planWrites(report, a, settled);
      writeFileSync(values.out, writesSql(writes));
      console.log(`${writes.length} rows gain passive effects; body written to ${values.out}.`);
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
