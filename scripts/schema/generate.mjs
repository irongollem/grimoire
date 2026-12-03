#!/usr/bin/env node
/**
 * Writes src/types/database.generated.ts (`supabase gen types typescript`), the column list an import reads
 * (src/lib/campaign/tableColumns.generated.ts) and the schema snapshot supabase/schema/
 * from a FRESH database holding exactly this checkout's migrations (#1328).
 *
 *   npm run db:types          write both (starts a throwaway database of its own, through the heavy lock)
 *   npm run db:types:check    the same, but fail when what is committed differs
 *   node scripts/schema/generate.mjs --check --running
 *                             CI: the database job already replayed every migration into a stack, use it directly
 *
 * Why a throwaway stack and never the shared one: the shared `grimoire` stack carries other branches' unapplied
 * migrations, so types generated from it describe a schema no checkout has. This copies supabase/config.toml and
 * supabase/migrations to a temp dir under its own project id and free ports, starts only the database there, and
 * removes it (volumes included) afterwards.
 *
 * Why a pinned CLI: generated output differs between CLI versions, so locally the CLI is
 * `npx supabase@<version>` with the version CI pins in release.yml (the one place it lives; see snapshot.mjs).
 *
 * Plain node, no dependencies: CI runs it before anything is installed.
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, statSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { pinnedCliVersion, ROW_SNAPSHOTS, rowSnapshotPath, rowSnapshotQuery, splitDump, tableColumnsModule, throwawayConfig, wrapTypes } from "./snapshot.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const TYPES_FILE = "src/types/database.generated.ts";
const COLUMNS_FILE = "src/lib/campaign/tableColumns.generated.ts";
const SCHEMA_DIR = "supabase/schema";
const KEEP = new Set(["README.md"]); // static, hand-written, not part of the comparison
const args = new Set(process.argv.slice(2));
const check = args.has("--check");
const running = args.has("--running");

function run(cmd, cmdArgs, options = {}) {
  const result = spawnSync(cmd, cmdArgs, { encoding: "utf8", maxBuffer: 1 << 28, ...options });
  if (result.status !== 0) {
    const detail = [result.stderr, result.stdout].filter(Boolean).join("\n").trim().split("\n").slice(-25).join("\n");
    throw new Error(`${cmd} ${cmdArgs.join(" ")} failed (${result.status ?? result.signal})\n${detail}`);
  }
  return result.stdout;
}

/** n distinct free ports. Every server stays open until all n are known, so none can be handed out twice. */
async function freePorts(n) {
  const servers = [];
  try {
    for (let i = 0; i < n; i++) {
      const server = createServer();
      await new Promise((resolveListen, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolveListen);
      });
      servers.push(server);
    }
    return servers.map((server) => server.address().port);
  } finally {
    await Promise.all(servers.map((server) => new Promise((done) => server.close(done))));
  }
}

function listFiles(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...listFiles(full));
    else out.push(full);
  }
  return out;
}

/** Everything the generator owns, as Map<repo-relative path, text>. */
function generate(cli, workdir, container) {
  const types = run(cli[0], [...cli.slice(1), "gen", "types", "typescript", "--local", "--workdir", workdir], { stdio: ["ignore", "pipe", "pipe"] });
  const dump = run("docker", ["exec", container, "pg_dump", "-U", "postgres", "-d", "postgres", "--schema-only", "--no-owner", "-n", "public", "-n", "private"]);
  const files = new Map([[TYPES_FILE, wrapTypes(types)], [COLUMNS_FILE, tableColumnsModule(types)]]);
  for (const [path, text] of splitDump(dump)) files.set(`${SCHEMA_DIR}/${path}`, text);
  for (const snapshot of ROW_SNAPSHOTS) {
    const rows = JSON.parse(run("docker", ["exec", "-i", container, "psql", "-U", "postgres", "-d", "postgres", "-qAt", "-v", "ON_ERROR_STOP=1"], { input: rowSnapshotQuery(snapshot) }));
    files.set(`${SCHEMA_DIR}/${rowSnapshotPath(snapshot)}`, `${JSON.stringify(rows, null, 2)}\n`);
  }
  return files;
}

function committed() {
  const files = new Map();
  for (const path of [TYPES_FILE, COLUMNS_FILE]) {
    const full = join(ROOT, path);
    if (existsSync(full)) files.set(path, readFileSync(full, "utf8"));
  }
  for (const full of listFiles(join(ROOT, SCHEMA_DIR))) {
    const rel = relative(join(ROOT, SCHEMA_DIR), full);
    if (!KEEP.has(rel)) files.set(`${SCHEMA_DIR}/${rel}`, readFileSync(full, "utf8"));
  }
  return files;
}

function writeAll(files) {
  for (const full of listFiles(join(ROOT, SCHEMA_DIR))) {
    if (!KEEP.has(relative(join(ROOT, SCHEMA_DIR), full))) rmSync(full);
  }
  for (const [path, text] of files) {
    const full = join(ROOT, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
  }
  // Drop folders the removals emptied.
  const prune = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        prune(full);
        if (readdirSync(full).length === 0) rmSync(full, { recursive: true });
      }
    }
  };
  prune(join(ROOT, SCHEMA_DIR));
}

function differences(fresh, onDisk) {
  const out = [];
  for (const [path, text] of fresh) {
    if (!onDisk.has(path)) out.push(`added:   ${path}`);
    else if (onDisk.get(path) !== text) out.push(`changed: ${path}`);
  }
  for (const path of onDisk.keys()) if (!fresh.has(path)) out.push(`removed: ${path}`);
  return out.sort();
}

async function main() {
  const pin = pinnedCliVersion(readFileSync(join(ROOT, ".github/workflows/release.yml"), "utf8"));
  let files;
  if (running) {
    const have = run("supabase", ["--version"]).trim();
    if (have !== pin) throw new Error(`supabase CLI ${have} is on PATH but release.yml pins ${pin}`);
    const config = readFileSync(join(ROOT, "supabase/config.toml"), "utf8");
    const projectId = config.match(/^project_id\s*=\s*"([^"]+)"/m)?.[1];
    files = generate(["supabase"], ROOT, `supabase_db_${projectId}`);
  } else {
    const tmp = mkdtempSync(join(tmpdir(), "grimoire-dbtypes-"));
    const projectId = `grimoire-dbtypes-${process.pid}`;
    const cli = ["npx", "-y", `supabase@${pin}`];
    const stop = () => spawnSync(cli[0], [...cli.slice(1), "stop", "--no-backup", "--workdir", tmp], { stdio: "ignore" });
    for (const signal of ["SIGINT", "SIGTERM"]) {
      process.once(signal, () => {
        stop();
        rmSync(tmp, { recursive: true, force: true });
        process.exit(130);
      });
    }
    try {
      mkdirSync(join(tmp, "supabase"));
      cpSync(join(ROOT, "supabase/migrations"), join(tmp, "supabase/migrations"), { recursive: true });
      const [api, db, shadow] = await freePorts(3);
      const ports = { api, db, shadow };
      writeFileSync(join(tmp, "supabase/config.toml"), throwawayConfig(readFileSync(join(ROOT, "supabase/config.toml"), "utf8"), projectId, ports));
      console.log(`Starting a throwaway database (supabase@${pin}, project ${projectId}, port ${ports.db})...`);
      run(cli[0], [...cli.slice(1), "db", "start", "--workdir", tmp]);
      files = generate(cli, tmp, `supabase_db_${projectId}`);
    } finally {
      stop();
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  if (check) {
    const diff = differences(files, committed());
    if (diff.length > 0) {
      console.error(`::error::The generated database types or schema snapshot are out of date with the migrations.\nRun \`npm run db:types\` and commit the result:\n${diff.slice(0, 40).join("\n")}${diff.length > 40 ? `\n... and ${diff.length - 40} more` : ""}`);
      process.exit(1);
    }
    console.log(`Generated types and schema snapshot are current (${files.size - 1} snapshot files).`);
    return;
  }
  writeAll(files);
  console.log(`Wrote ${TYPES_FILE}, ${COLUMNS_FILE} and ${files.size - 2} files under ${SCHEMA_DIR}/.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
