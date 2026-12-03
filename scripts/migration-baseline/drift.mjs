#!/usr/bin/env node
// Compares production's schema with what the migrations build (#1324, runbook step 6). Read-only on production.
//
//   npm run heavy -- 'node scripts/migration-baseline/drift.mjs'
//
// Dumps `public` and `private` from the linked project and from a throwaway database holding this checkout's
// migrations, with the same `supabase db dump`, and prints every line one side has and the other lacks. Lines that
// only moved (a column's position, a policy's role order) cancel out; what remains is drift to resolve with a
// migration before a baseline merges, because the baseline is what every fresh database builds and production keeps
// whatever it actually ran. Needs the checkout linked (`supabase link`); it prints no data, only definitions.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { readMigrations, withStack } from "./stack.mjs";

const ROOT = resolve(import.meta.dirname, "../..");
const SCHEMAS = "public,private";

function dump(args, file) {
  const r = spawnSync("supabase", ["db", "dump", ...args, "--schema", SCHEMAS, "-f", file], { cwd: ROOT, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`supabase db dump ${args.join(" ")} failed:\n${r.stderr.slice(-800)}`);
  return readFileSync(file, "utf8");
}

/** Lines of `a` that `b` lacks, counted, so a line that only moved between them cancels out. */
export function unmatched(a, b) {
  const count = new Map();
  for (const l of b.split("\n")) if (l.trim()) count.set(l, (count.get(l) ?? 0) + 1);
  const out = [];
  for (const l of a.split("\n")) {
    if (!l.trim()) continue;
    const n = count.get(l) ?? 0;
    if (n > 0) count.set(l, n - 1);
    else out.push(l);
  }
  return out;
}

async function main() {
  const dir = mkdtempSync(join(tmpdir(), "grimoire-drift-"));
  try {
    const production = dump(["--linked"], join(dir, "production.sql"));
    const built = await withStack(ROOT, "drift", readMigrations(join(ROOT, "supabase/migrations")), async (s) => dump(["--db-url", s.dbUrl], join(dir, "built.sql")));
    const onlyProduction = unmatched(production, built);
    const onlyBuilt = unmatched(built, production);
    for (const l of onlyProduction) console.log(`production: ${l}`);
    for (const l of onlyBuilt) console.log(`migrations: ${l}`);
    console.log(`\n${onlyProduction.length} line(s) only in production, ${onlyBuilt.length} only in what the migrations build.`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] === import.meta.filename) await main();
