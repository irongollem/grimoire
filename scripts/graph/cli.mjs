#!/usr/bin/env node
/**
 * Build or check the local graphify knowledge graph (#1330).
 *
 *   npm run graph            rebuild the code graph (no model call), then stamp the commit it describes
 *   npm run graph -- --check report whether a graph exists and is current; exit 0 fresh, 2 missing, 3 stale
 *
 * The rebuild refuses to run without graphify's SQL parser: without `tree_sitter_sql` graphify skips every `.sql`
 * file with one warning, and the whole `supabase/` layer (every migration, policy and function) is silently absent
 * from a graph that otherwise looks complete. The design rationale CLAUDE.md mentions comes from the `/graphify`
 * skill's document pass, which needs a model; this script keeps the code graph current and leaves that pass to it.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { judgeFreshness } from "./freshness.mjs";

const root = resolve(import.meta.dirname, "../..");
const stampPath = join(root, "graphify-out", "BUILT_AT.json");

function git(args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
}

function readStamp() {
  if (!existsSync(join(root, "graphify-out", "graph.json")) || !existsSync(stampPath)) return null;
  return JSON.parse(readFileSync(stampPath, "utf8"));
}

function changedSince(commit) {
  try {
    const out = git(["diff", "--name-only", `${commit}..HEAD`]);
    return out === "" ? 0 : out.split("\n").length;
  } catch {
    return null;
  }
}

function graphifyBin() {
  const probe = spawnSync("which", ["graphify"], { encoding: "utf8" });
  return probe.status === 0 ? probe.stdout.trim() : null;
}

function hasSqlParser(bin) {
  // graphify is a uv tool: its own python sits beside the entry point.
  const python = join(dirname(realpathSync(bin)), "python");
  return spawnSync(python, ["-c", "import tree_sitter_sql"], { stdio: "ignore" }).status === 0;
}

if (process.argv.includes("--check")) {
  const built = readStamp();
  const verdict = judgeFreshness({ built, changedSince: built ? changedSince(built.commit) : null });
  console.log(`graph ${verdict.state}: ${verdict.reason}`);
  process.exit({ fresh: 0, missing: 2, stale: 3 }[verdict.state]);
}

const bin = graphifyBin();
if (!bin) {
  console.error("graphify is not installed: uv tool install \"graphifyy[sql]\"");
  process.exit(1);
}
if (!hasSqlParser(bin)) {
  console.error(
    "graphify has no SQL parser, so the graph would silently leave out supabase/ (every migration, policy and function).\n" +
      "Install it first: uv tool install --upgrade \"graphifyy[sql]\"",
  );
  process.exit(1);
}

const run = spawnSync(bin, ["update", "."], { cwd: root, stdio: "inherit" });
if (run.status !== 0) process.exit(run.status ?? 1);
writeFileSync(stampPath, `${JSON.stringify({ commit: git(["rev-parse", "HEAD"]), at: new Date().toISOString().slice(0, 10) })}\n`);
console.log(`graph built at ${git(["rev-parse", "--short", "HEAD"])}`);
