#!/usr/bin/env node
// Prints a migration by its version, wherever it lives: in supabase/migrations/, or in git history once a baseline
// (#1324) folded it away. The docs and code comments cite hundreds of versions; this keeps every citation readable.
//
//   npm run migration:show -- 20260629000002
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
const DIR = "supabase/migrations";

export function findInTree(version, names) {
  return names.find((n) => n.startsWith(`${version}_`) && n.endsWith(".sql"));
}

/** The last commit that still held the file, and its path there. */
export function findInHistory(version, git) {
  const log = git(["log", "--diff-filter=D", "--format=%H", "--name-only", "-1", "--", `:(glob)${DIR}/${version}_*.sql`]).trim().split("\n").filter(Boolean);
  if (log.length < 2) return null;
  return { commit: `${log[0]}^`, path: log[1] };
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
