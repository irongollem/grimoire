#!/usr/bin/env node
// Folds every migration into one baseline that builds the same database (#1324).
//
//   npm run heavy -- 'node scripts/migration-baseline/build.mjs'
//
// How: start a throwaway database with no migrations and one with all of them, dump both whole (structure and rows,
// every schema), and keep each block of the second dump the first lacks, in pg_dump's order (which is a restore order:
// tables, then rows, then indexes, constraints, triggers and policies). Cron jobs are rebuilt with cron.schedule.
// Then it starts a third database from the baseline alone and requires its dump to equal the migrated one's; on any
// difference it fails and leaves the migrations folder as it was.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { blocks, comparable, headerParts, isPlatformNoise } from "./dump.mjs";
import { readMigrations, withStack } from "./stack.mjs";

const ROOT = resolve(import.meta.dirname, "../..");
const MIGRATIONS = join(ROOT, "supabase/migrations");

function readJobs(stack) {
  const out = stack.psql("select coalesce(json_agg(json_build_object('name', jobname, 'schedule', schedule, 'command', command, 'active', active) order by jobname), '[]') from cron.job;");
  return JSON.parse(out.trim());
}

/**
 * Objects that belong to an extension: creating the extension grants on them by itself (Supabase's extension hooks), so
 * restating those grants fails ("grant options cannot be granted back to your own grantor"). Keyed as pg_dump names
 * them: "<schema>|<object name without arguments>", plus each schema an extension created as "<schema>|*".
 */
function readExtensionMembers(stack, extensions) {
  if (extensions.length === 0) return new Set();
  const names = extensions.map((e) => `'${e.replace(/'/g, "''")}'`).join(", ");
  const out = stack.psql(`
    select n.nspname || '|' || p.proname from pg_depend d join pg_extension e on e.oid = d.refobjid
      join pg_proc p on d.classid = 'pg_proc'::regclass and p.oid = d.objid join pg_namespace n on n.oid = p.pronamespace
      where d.deptype = 'e' and e.extname in (${names})
    union select n.nspname || '|' || c.relname from pg_depend d join pg_extension e on e.oid = d.refobjid
      join pg_class c on d.classid = 'pg_class'::regclass and c.oid = d.objid join pg_namespace n on n.oid = c.relnamespace
      where d.deptype = 'e' and e.extname in (${names})
    union select n.nspname || '|*' from pg_depend d join pg_extension e on e.oid = d.refobjid
      join pg_namespace n on d.classid = 'pg_namespace'::regclass and n.oid = d.objid
      where d.deptype = 'e' and e.extname in (${names});`);
  return new Set(out.split("\n").filter(Boolean));
}

/** Whether a grant block is on an object an extension created. */
function isExtensionGrant(block, members) {
  const h = headerParts(block.header);
  if (!h || (h.type !== "ACL" && h.type !== "DEFAULT ACL")) return false;
  if (members.has(`${h.schema}|*`)) return true;
  const schemaGrant = /^SCHEMA (\S+)$/.exec(h.name);
  if (schemaGrant) return members.has(`${schemaGrant[1]}|*`);
  const object = /^(?:FUNCTION|TABLE|SEQUENCE|AGGREGATE|PROCEDURE) ([^(]+)/.exec(h.name);
  return Boolean(object && members.has(`${h.schema}|${object[1]}`));
}

/** Extensions the migrations create, as pg_dump names them. */
function createdExtensions(emptyDump, fullDump) {
  const have = new Set(blocks(emptyDump).map((b) => b.key));
  return blocks(fullDump)
    .filter((b) => headerParts(b.header)?.type === "EXTENSION" && !have.has(b.key))
    .map((b) => headerParts(b.header).name);
}

function dollar(text) {
  let tag = "$cron$";
  for (let i = 0; text.includes(tag); i++) tag = `$cron${i}$`;
  return `${tag}${text}${tag}`;
}

/** The statements that turn `before` into `after` for one block both dumps hold. */
function changedBlock(before, after) {
  const h = headerParts(after.header);
  const old = new Set(before.body.split("\n"));
  const now = new Set(after.body.split("\n"));
  if (h?.data) return after.body.split("\n").filter((l) => !old.has(l)).join("\n"); // rows the migrations added
  if (h?.type === "DEFAULT ACL" || h?.type === "ACL") {
    const revoked = [...old]
      .filter((l) => !now.has(l) && /^(ALTER DEFAULT PRIVILEGES .* )?GRANT /.test(l))
      .map((l) => l.replace(/ GRANT (.*) TO (.*?)( WITH GRANT OPTION)?;$/, " REVOKE $1 FROM $2;"));
    if (revoked.some((l) => !/ REVOKE /.test(l))) throw new Error(`cannot invert a grant in ${after.key}`);
    return [...revoked, ...after.body.split("\n").filter((l) => !old.has(l))].join("\n");
  }
  const strip = (s) => s.split("\n").filter((l) => !/^SET default_(tablespace|table_access_method) /.test(l)).join("\n");
  if (strip(before.body) === strip(after.body)) return "";
  throw new Error(`the migrations changed ${after.key}, and the builder does not know how to restate that`);
}

/** A default-privileges block for objects postgres creates, the only defaults the migration runner can change. */
const isOwnDefaults = (b) => headerParts(b.header)?.type === "DEFAULT ACL" && / FOR ROLE postgres /.test(b.body);

export function cut(emptyDump, fullDump, jobs, members = new Set()) {
  const before = new Map(blocks(emptyDump).map((b) => [b.key, b]));
  // A fresh stack's default privileges give the API roles rights on every table postgres creates (TRUNCATE, MAINTAIN,
  // ...), and pg_dump's grants only add to what an object already has. So the baseline first takes those defaults
  // away, creates everything with nothing granted by default, and restates the final defaults in full at the end.
  const clear = [...before.values()]
    .filter(isOwnDefaults)
    .flatMap((b) => b.body.split("\n"))
    .filter((l) => /^ALTER DEFAULT PRIVILEGES .* GRANT /.test(l) && !/ TO postgres( WITH GRANT OPTION)?;$/.test(l))
    .map((l) => l.replace(/ GRANT (.*) TO (.*?)( WITH GRANT OPTION)?;$/, " REVOKE $1 FROM $2;"));
  const [preamble, ...rest] = blocks(fullDump);
  const statements = [];
  for (const b of rest) {
    if (isPlatformNoise(b)) continue;
    const prior = before.get(b.key);
    let sql = isOwnDefaults(b) ? b.body : prior ? (prior.body === b.body ? "" : changedBlock(prior, b)) : b.body;
    // Creating the extension already gave postgres its grant option on the extension's objects, and a role cannot be
    // granted an option back by itself; the grants to the API roles still have to be restated.
    if (isExtensionGrant(b, members)) sql = sql.split("\n").filter((l) => !l.endsWith(" TO postgres WITH GRANT OPTION;")).join("\n");
    if (sql.trim()) statements.push(`-- ${b.key}\n${sql.trim()}`);
  }
  const settings = preamble.body.split("\n").filter((l) => /^(SET |SELECT pg_catalog\.set_config)/.test(l) && !/transaction_timeout/.test(l));
  const cron = jobs.map((j) => `select cron.schedule(${dollar(j.name)}, ${dollar(j.schedule)}, ${dollar(j.command)});${j.active ? "" : `\nupdate cron.job set active = false where jobname = ${dollar(j.name)};`}`);
  return { settings, statements: [`-- Default privileges, cleared while the objects are created (restated below)\n${clear.join("\n")}`, ...statements], cron };
}

export function render(version, from, to, count, { settings, statements, cron }) {
  return `-- Baseline (#1324): the ${count} migrations from ${from} to ${to}, folded into one file that builds the same
-- database. Generated by scripts/migration-baseline/build.mjs from a fresh database holding all of them, which then
-- built a database from this file alone and found the two equal, structure and rows. Never edit it by hand: a
-- change is a new migration after it. A migration's history lives in git (\`git log -- supabase/migrations\` before
-- this commit), and the definition of any object now is in supabase/schema/.

${settings.join("\n")}

${statements.join("\n\n")}

-- Cron jobs, scheduled the way the migrations scheduled them.
${cron.join("\n")}

select pg_catalog.set_config('search_path', 'public', false);
`;
}

async function build() {
  const files = readMigrations(MIGRATIONS);
  const names = [...files.keys()];
  if (names.length < 2) throw new Error("there is nothing to fold: the migrations folder holds one file or none");
  const version = names.at(-1).slice(0, 14);
  const emptyDump = await withStack(ROOT, "empty", new Map(), async (s) => s.dump());
  const { fullDump, jobs, members } = await withStack(ROOT, "full", files, async (s) => {
    const dump = s.dump();
    return { fullDump: dump, jobs: readJobs(s), members: readExtensionMembers(s, createdExtensions(emptyDump, dump)) };
  });
  const text = render(version, names[0].slice(0, 14), version, names.length, cut(emptyDump, fullDump, jobs, members));
  const name = `${version}_baseline.sql`;
  await verify(name, text, { fullDump, jobs });
  for (const n of names) rmSync(join(MIGRATIONS, n));
  writeFileSync(join(MIGRATIONS, name), text);
  console.log(`wrote supabase/migrations/${name} (${Math.round(text.length / 1024)} kB) in place of ${names.length} migrations`);
}

/**
 * Differences that are not differences, each matched exactly and reported, never silently dropped:
 * - an expression Postgres re-nested when it parsed the dumped text again (AND chains lose redundant parentheses);
 * - postgres's own grant option on an extension's functions, which creating the extension in one step gives it and the
 *   migrations' older route did not. The grants to the API roles are compared as usual.
 */
export function tolerate(missing, extra) {
  const byHeader = (list) => new Map(list.map((x) => [x.split("\n")[0], x]));
  const want = byHeader(missing);
  const got = byHeader(extra);
  const tolerated = [];
  const noParens = (x) => x.replace(/[()]/g, "");
  const ownOption = /^(GRANT ALL ON FUNCTION extensions\..* TO postgres WITH GRANT OPTION;|SET SESSION AUTHORIZATION postgres;|RESET SESSION AUTHORIZATION;)$/;
  for (const [header, w] of want) {
    const g = got.get(header);
    if (g === undefined) continue;
    const h = headerParts(header);
    let reason = null;
    if ((h?.type === "TABLE" || h?.type === "TRIGGER") && noParens(w) === noParens(g)) reason = "re-nested expression";
    else if (h?.type === "ACL" && h.schema === "extensions" && g.split("\n").filter((l) => !ownOption.test(l)).join("\n") === w) reason = "postgres's own grant option on an extension function";
    if (!reason) continue;
    tolerated.push(`${header} (${reason})`);
    want.delete(header);
    got.delete(header);
  }
  return { tolerated, missing: [...want.values()], extra: [...got.values()] };
}

async function verify(name, text, want) {
  const got = await withStack(ROOT, "baseline", new Map([[name, text]]), async (s) => ({ dump: s.dump(), jobs: readJobs(s) }));
  const a = comparable(want.fullDump);
  const b = comparable(got.dump);
  const inB = new Set(b);
  const inA = new Set(a);
  let missing = a.filter((x) => !inB.has(x));
  let extra = b.filter((x) => !inA.has(x));
  const { tolerated, missing: m2, extra: e2 } = tolerate(missing, extra);
  missing = m2;
  extra = e2;
  const options = tolerated.filter((t) => t.endsWith("(postgres's own grant option on an extension function)"));
  for (const t of tolerated.filter((t) => !options.includes(t))) console.log(`tolerated: ${t}`);
  if (options.length) console.log(`tolerated: postgres's own grant option on ${options.length} extension functions`);
  const jobsDiffer = JSON.stringify(want.jobs) !== JSON.stringify(got.jobs);
  if (missing.length || extra.length || jobsDiffer) {
    const kinds = (list) => {
      const n = new Map();
      for (const x of list) {
        const h = headerParts(x.split("\n")[0]);
        const k = h ? `${h.type} in ${h.schema}` : x.split("\n")[0];
        n.set(k, (n.get(k) ?? 0) + 1);
      }
      return [...n].map(([k, c]) => `${c} ${k}`).join(", ");
    };
    const dir = mkdtempSync(join(tmpdir(), "grimoire-baseline-diff-"));
    writeFileSync(join(dir, "migrated.sql"), want.fullDump);
    writeFileSync(join(dir, "baseline-built.sql"), got.dump);
    writeFileSync(join(dir, "baseline.sql"), text);
    console.error(`missing: ${kinds(missing)}\nextra: ${kinds(extra)}\ndumps kept in ${dir}`);
    for (const x of missing.slice(0, 20)) console.error(`- ${x.slice(0, 600)}\n`);
    for (const x of extra.slice(0, 20)) console.error(`+ ${x.slice(0, 600)}\n`);
    if (jobsDiffer) console.error("cron jobs differ");
    throw new Error(`the baseline builds a different database: ${missing.length} block(s) missing, ${extra.length} extra`);
  }
  console.log(`verified: the baseline builds the same database (${a.length} blocks, ${want.jobs.length} cron jobs)`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await build();
