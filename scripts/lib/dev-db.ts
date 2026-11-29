/**
 * The primitives the local-dev scripts use to talk to the running Supabase
 * stack over `psql`.
 *
 * Extracted from `dev-auth.ts` so `dev-fixture-content.ts` can use them without
 * importing the script that owns the sign-in flow — and so the loopback guard in
 * `dev-auth.ts` stays the only place that decides *which* stack gets addressed.
 * These take a `dbUrl` and ask no questions about it; run them past that guard.
 *
 * A machine without a host `psql` runs the one inside the stack's own database
 * container instead (`psqlInvocation`): the stack is already running there, so
 * a second Postgres client on the host is a setup step with nothing behind it.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/** Where psql runs: the host's own, or the one inside the stack's database container. */
export type PsqlHost = { kind: "host" } | { kind: "container"; name: string };

/** A psql run, ready for `execFileSync` / `spawnSync`. `input` is the script fed on stdin, when there is one. */
export interface PsqlInvocation {
  command: string;
  args: string[];
  input?: string;
}

/**
 * Builds the psql run for `args` against `dbUrl`, with `file` as its script.
 *
 * Inside the container the host's published port means nothing: the database
 * listens on 5432 there, so the URL keeps its user, password and database and
 * only its address changes. A host path means nothing in there either, so the
 * file goes in on stdin.
 */
export function psqlInvocation(
  dbUrl: string,
  args: string[],
  where: PsqlHost,
  file?: string,
  read: (path: string) => string = (path) => readFileSync(path, "utf8"),
): PsqlInvocation {
  if (where.kind === "host") {
    return { command: "psql", args: [dbUrl, ...args, ...(file ? ["-f", file] : [])] };
  }
  const inside = new URL(dbUrl);
  inside.hostname = "127.0.0.1";
  inside.port = "5432";
  return {
    command: "docker",
    args: ["exec", "-i", where.name, "psql", inside.toString(), ...args],
    ...(file ? { input: read(file) } : {}),
  };
}

/** The container name the Supabase CLI gives the stack's database: `supabase_db_<project_id>`. */
export function databaseContainer(configToml: string): string {
  const projectId = /^project_id\s*=\s*"([^"]+)"/m.exec(configToml)?.[1];
  if (!projectId) {
    throw new Error("No psql on this machine, and no project_id in supabase/config.toml to find the database container by.");
  }
  return `supabase_db_${projectId}`;
}

let detected: PsqlHost | undefined;

/** The host's psql when it has one, else the local stack's database container. */
export function localPsql(): PsqlHost {
  if (detected) return detected;
  if (!spawnSync("psql", ["--version"], { stdio: "ignore" }).error) {
    detected = { kind: "host" };
  } else {
    const config = readFileSync(resolve(import.meta.dirname, "../../supabase/config.toml"), "utf8");
    detected = { kind: "container", name: databaseContainer(config) };
  }
  return detected;
}

/**
 * Runs one statement and returns stdout, tab-separated and trimmed.
 *
 * The buffer is generous because the fixture clone reads whole tables back in a
 * single `select`.
 */
export function sql(dbUrl: string, statement: string): string {
  const run = psqlInvocation(dbUrl, ["-At", "-F", "\t", "-c", statement], localPsql());
  return execFileSync(run.command, run.args, {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  }).trim();
}

/** Single-quotes a value for interpolation into a statement. */
export function quote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}
