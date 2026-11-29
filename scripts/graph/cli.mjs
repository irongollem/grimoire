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
import { countChanged, judgeFreshness } from "./freshness.mjs";

const root = resolve(import.meta.dirname, "../..");
const graphPath = join(root, "graphify-out", "graph.json");
const stampPath = join(root, "graphify-out", "BUILT_AT.json");

function git(args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
}

/** The stamp of the last build, or null when there is no graph, no stamp, or a stamp that cannot be read. */
function readStamp() {
  if (!existsSync(graphPath) || !existsSync(stampPath)) return null;
  try {
    const stamp = JSON.parse(readFileSync(stampPath, "utf8"));
    return typeof stamp?.commit === "string" && typeof stamp?.at === "string" ? stamp : null;
  } catch {
    // A truncated or hand-edited stamp says nothing about what the graph describes: treat it as no graph.
    return null;
  }
}

function changedSince(commit) {
  try {
    return countChanged(git(["diff", "--name-only", commit]), git(["ls-files", "--others", "--exclude-standard"]));
  } catch {
    return null;
  }
}

function graphifyBin() {
  const probe = spawnSync("which", ["graphify"], { encoding: "utf8" });
  return probe.status === 0 ? probe.stdout.trim() : null;
}

/** graphify's own interpreter: it is a uv tool, so its python sits beside the entry point. Null when it does not. */
function graphifyPython(bin) {
  const dir = dirname(realpathSync(bin));
  return ["python", "python3"].map((name) => join(dir, name)).find((path) => existsSync(path)) ?? null;
}

function hasSqlParser(python) {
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
const python = graphifyPython(bin);
if (!python) {
  console.error(
    `Cannot find graphify's own python beside ${realpathSync(bin)}, so the SQL parser cannot be checked.\n` +
      "Install graphify as a uv tool: uv tool install --upgrade \"graphifyy[sql]\"",
  );
  process.exit(1);
}
if (!hasSqlParser(python)) {
  console.error(
    "graphify has no SQL parser, so the graph would silently leave out supabase/ (every migration, policy and function).\n" +
      "Install it first: uv tool install --upgrade \"graphifyy[sql]\"",
  );
  process.exit(1);
}

const run = spawnSync(bin, ["update", "."], { cwd: root, stdio: "inherit" });
if (run.status !== 0) process.exit(run.status ?? 1);
if (!existsSync(graphPath)) {
  console.error("graphify finished without writing graphify-out/graph.json; nothing was stamped.");
  process.exit(1);
}
writeFileSync(stampPath, `${JSON.stringify({ commit: git(["rev-parse", "HEAD"]), at: new Date().toISOString().slice(0, 10) })}\n`);
console.log(`graph built at ${git(["rev-parse", "--short", "HEAD"])}`);
