// A throwaway Supabase database for the baseline builder (#1324): its own project id, free ports and no seed, as
// scripts/schema/generate.mjs starts one, but with the migrations it is handed, and with a whole-database dump.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pinnedCliVersion, throwawayConfig } from "../schema/snapshot.mjs";

export function run(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 1 << 30, ...options });
  if (result.status !== 0) {
    const detail = [result.stderr, result.stdout].filter(Boolean).join("\n").trim().split("\n").slice(-30).join("\n");
    throw new Error(`${cmd} ${args.join(" ")} failed (${result.status ?? result.signal})\n${detail}`);
  }
  return result.stdout;
}

async function freePorts(n) {
  const servers = [];
  try {
    for (let i = 0; i < n; i++) {
      const server = createServer();
      await new Promise((ok, fail) => {
        server.once("error", fail);
        server.listen(0, "127.0.0.1", ok);
      });
      servers.push(server);
    }
    return servers.map((s) => s.address().port);
  } finally {
    await Promise.all(servers.map((s) => new Promise((done) => s.close(done))));
  }
}

/** Schemas a dump leaves out: the CLI's own migration history, which says which files ran, not what they built. */
const EXCLUDE_SCHEMAS = ["supabase_migrations"];

/**
 * Starts a throwaway stack holding exactly `migrationFiles` (Map<file name, text>), runs `use(stack)`, and always
 * removes the stack. `stack.dump()` is the whole database as plain SQL, structure and rows, read as supabase_admin so
 * the platform's schemas are readable; `stack.psql(sql)` runs a query as postgres; `stack.dbUrl` reaches it from the host.
 */
export async function withStack(root, label, migrationFiles, use) {
  const pin = pinnedCliVersion(readFileSync(join(root, ".github/workflows/release.yml"), "utf8"));
  const cli = ["npx", "-y", `supabase@${pin}`];
  const tmp = mkdtempSync(join(tmpdir(), `grimoire-baseline-${label}-`));
  const projectId = `grimoire-baseline-${label}-${process.pid}`;
  const stop = () => spawnSync(cli[0], [...cli.slice(1), "stop", "--no-backup", "--workdir", tmp], { stdio: "ignore" });
  try {
    mkdirSync(join(tmp, "supabase/migrations"), { recursive: true });
    for (const [name, text] of migrationFiles) writeFileSync(join(tmp, "supabase/migrations", name), text);
    const [api, db, shadow] = await freePorts(3);
    writeFileSync(join(tmp, "supabase/config.toml"), throwawayConfig(readFileSync(join(root, "supabase/config.toml"), "utf8"), projectId, { api, db, shadow }));
    console.log(`[${label}] starting a throwaway database with ${migrationFiles.size} migration(s) (supabase@${pin})...`);
    run(cli[0], [...cli.slice(1), "db", "start", "--workdir", tmp]);
    const container = `supabase_db_${projectId}`;
    const stack = {
      dbUrl: `postgresql://postgres:postgres@127.0.0.1:${db}/postgres`,
      dump: () =>
        run("docker", ["exec", container, "pg_dump", "-U", "supabase_admin", "-d", "postgres", "--no-owner", "--column-inserts", "--rows-per-insert=1", ...EXCLUDE_SCHEMAS.flatMap((s) => ["-N", s])]),
      psql: (sql) => run("docker", ["exec", "-i", container, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-qAt"], { input: sql }),
    };
    return await use(stack);
  } finally {
    stop();
    rmSync(tmp, { recursive: true, force: true });
  }
}

export function readMigrations(dir) {
  const files = new Map();
  for (const name of run("ls", [dir]).split("\n").filter((n) => n.endsWith(".sql")).sort()) {
    files.set(name, readFileSync(join(dir, name), "utf8"));
  }
  return files;
}


