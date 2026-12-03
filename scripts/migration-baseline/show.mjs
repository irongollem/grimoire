#!/usr/bin/env node
// Prints a migration by its version, wherever it lives: in supabase/migrations/, or in git history once a baseline
// (#1324) folded it away. The docs and code comments cite hundreds of versions; this keeps every citation readable.
// A baseline reuses the version of the newest migration it folds, so a baseline file never answers for a version: the
// citation means the migration that first carried it. Open the baseline itself by its path.
//
//   npm run migration:show -- 20260629000002
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
const DIR = "supabase/migrations";

const isBaseline = (name) => name.endsWith("_baseline.sql");

export function findInTree(version, names) {
  return names.find((n) => n.startsWith(`${version}_`) && n.endsWith(".sql") && !isBaseline(n));
}

/** The last commit that still held the file, and its path there; a deleted baseline that shared the version is passed over. */
export function findInHistory(version, git) {
  const lines = git(["log", "--diff-filter=D", "--format=%H", "--name-only", "--", `:(glob)${DIR}/${version}_*.sql`]).split("\n").filter(Boolean);
  let commit = null;
  for (const line of lines) {
    if (/^[0-9a-f]{40}$/.test(line)) commit = line;
    else if (commit !== null && !isBaseline(line)) return { commit: `${commit}^`, path: line };
  }
  return null;
}

function main() {
  const version = process.argv[2];
  if (!/^\d{14}$/.test(version ?? "")) throw new Error("usage: npm run migration:show -- <14-digit version>");
  const here = existsSync(join(ROOT, DIR)) ? findInTree(version, readdirSync(join(ROOT, DIR))) : undefined;
  if (here) {
    process.stdout.write(readFileSync(join(ROOT, DIR, here), "utf8"));
    return;
  }
  const git = (args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28 });
  const found = findInHistory(version, git);
  if (!found) throw new Error(`no migration ${version} in ${DIR}/ or in git history`);
  console.error(`-- ${found.path}, as of ${found.commit} (folded into a baseline since)`);
  process.stdout.write(git(["show", `${found.commit}:${found.path}`]));
}

if (process.argv[1] === import.meta.filename) main();
