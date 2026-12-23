#!/usr/bin/env tsx
/**
 * Brings the local stack's shared library in line with production's (#953).
 *
 * ## Why this exists
 *
 * A local library is whatever `seed.sql` carried when it was last pulled, and
 * because the seed loads *after* the migrations, an old dump undoes every data
 * migration since it was taken. One from before `20260722000002` still files
 * the SRD under `wotc-srd` and has no 2024 SRD at all, so a fixture campaign
 * that enables `srd-2014` / `srd-2024` (what `dev:auth` and `dev:demo` set up)
 * reads no SRD monsters, spells or items. A local repro of a monster bug then
 * fails for a reason that has nothing to do with the bug.
 *
 * ## What it does
 *
 * Reads every table in `LIBRARY_TABLES` from production and upserts the rows
 * into the local stack in one transaction (`lib/dev-library-sql.ts`). Local rows
 * production lacks are kept, since an older dump's user data may still point at
 * them (`npm run db:pull` is what replaces those), except in the two tables
 * nothing refers to by key, which are pruned to production's rows. Campaigns still on the retired
 * `wotc-srd` slug are moved to both SRD editions, as production's were.
 *
 * ## What it may touch
 *
 * Production is read, never written: rows come by paged GET (`remoteRows`) and
 * tile pack files by GET from the public asset CDN. Every write goes to the
 * local stack, through the loopback guard in `lib/dev-stack.ts`: the rows by way
 * of one temporary SQL file that is deleted whether or not the import succeeds,
 * the files into the local storage bucket (`npm run dev:buckets` makes it).
 * A published local tile pack version production does not publish is archived.
 *
 * Usage:
 *   npm run dev:library             # mirror production's library locally
 *   npm run dev:library -- --check  # compare row counts and tile pack versions, change nothing
 */
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { localPsql, psqlInvocation, quote, sql } from "./lib/dev-db.ts";
import { packFiles, packVersionDiff, type PackRow } from "./lib/dev-library-packs.ts";
import { buildMirrorSql, LIBRARY_TABLES, type MirrorTable } from "./lib/dev-library-sql.ts";
import { assertRemoteUrl, readLocalStack, remoteRows, resolveServiceTarget, serviceHeaders } from "./lib/dev-stack.ts";
import { pooled } from "./lib/pool.ts";

const PACK_BUCKET = "library-tile-packs";

/** Each table's insertable columns in the local schema: everything but dropped and generated ones. */
function readLocalColumns(dbUrl: string): Map<string, string[]> {
  const out = sql(
    dbUrl,
    `select c.relname, string_agg(a.attname, ',' order by a.attnum)
       from pg_attribute a
       join pg_class c on c.oid = a.attrelid
      where c.relnamespace = 'public'::regnamespace
        and c.relname in (${LIBRARY_TABLES.map((t) => quote(t.table)).join(", ")})
        and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
      group by c.relname`,
  );
  return new Map(out.split("\n").filter(Boolean).map((line) => {
    const [table, columns] = line.split("\t");
    return [table, columns.split(",")];
  }));
}

/** The SQL form of the two PostgREST filters `LIBRARY_TABLES` uses. */
function whereClause(table: string, filter: string): string {
  if (!filter) return "";
  const match = /^([a-z_]+)=(?:is\.null|eq\.([a-z_]+))$/.exec(filter);
  if (!match) throw new Error(`Cannot count ${table} locally under the filter ${filter}.`);
  const [, column, value] = match;
  return value === undefined ? ` where ${column} is null` : ` where ${column} = ${quote(value)}`;
}

/** The shared part of a table: all of it, or the rows its filter selects. */
function localCount(dbUrl: string, table: string, filter: string): number {
  return Number(sql(dbUrl, `select count(*) from public.${table}${whereClause(table, filter)}`));
}

function localPacks(dbUrl: string): PackRow[] {
  const out = sql(
    dbUrl,
    "select coalesce(jsonb_agg(jsonb_build_object('id', id, 'pack_id', pack_id, 'pack_version', pack_version, 'manifest', manifest)), '[]') " +
      "from public.library_tile_packs where status = 'published'",
  );
  return JSON.parse(out) as PackRow[];
}

/** Copies every file the published packs name, from the asset CDN into the local bucket. */
async function copyPackFiles(packs: PackRow[]): Promise<number> {
  const cdn = assertRemoteUrl(process.env.ASSET_CDN_URL);
  const local = resolveServiceTarget(false);
  const files = packs.flatMap(packFiles);
  await pooled(files, 8, async (path) => {
    const encoded = path.split("/").map(encodeURIComponent).join("/");
    const source = await fetch(`${cdn.origin}/${PACK_BUCKET}/${encoded}`, { method: "GET" });
    if (!source.ok) throw new Error(`Could not read ${path} from the asset CDN (${source.status}).`);
    const upload = await fetch(`${local.origin}/storage/v1/object/${PACK_BUCKET}/${encoded}`, {
      method: "POST",
      headers: serviceHeaders(local, { "Content-Type": "image/webp", "x-upsert": "true" }),
      body: await source.arrayBuffer(),
    });
    if (!upload.ok) {
      throw new Error(`Could not store ${path} locally (${upload.status}): ${await upload.text()}. Run \`npm run dev:buckets\`.`);
    }
  });
  return files.length;
}

async function remoteCount(remote: URL, key: string, table: string, filter: string): Promise<number> {
  const response = await fetch(`${remote.origin}/rest/v1/${table}?${filter ? `${filter}&` : ""}select=*&limit=1`, {
    method: "GET",
    headers: { apikey: key, Authorization: `Bearer ${key}`, Prefer: "count=exact" },
  });
  if (!response.ok) throw new Error(`Could not count ${table} in production (${response.status}): ${await response.text()}`);
  const range = response.headers.get("content-range");
  const total = range?.split("/")[1];
  if (total === undefined || total === "*") throw new Error(`Production did not report a count for ${table}.`);
  return Number(total);
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { check: { type: "boolean", default: false } } });

  const stack = readLocalStack();
  const remote = assertRemoteUrl(process.env.VITE_SUPABASE_URL);
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set. Run through `npm run dev:library`, which loads .env.local.");

  if (values.check) {
    for (const t of LIBRARY_TABLES) {
      const filter = "filter" in t ? t.filter : "";
      const [local, prod] = [localCount(stack.DB_URL, t.table, filter), await remoteCount(remote, key, t.table, filter)];
      console.log(`${t.table.padEnd(32)} local ${String(local).padStart(6)}   production ${String(prod).padStart(6)}`);
    }
    const legacy = sql(stack.DB_URL, "select count(*) from public.campaign_enabled_sources where source_slug = 'wotc-srd'");
    const published = (await remoteRows(remote, key, "library_tile_packs", "status=eq.published", "id")) as unknown as PackRow[];
    const differences = packVersionDiff(localPacks(stack.DB_URL), published);
    console.log(differences.length ? `\ntile packs that differ from production:\n  ${differences.join("\n  ")}` : "\ntile packs match production");
    console.log(`\ncampaigns still enabling the retired wotc-srd slug: ${legacy}`);
    console.log("Run without --check to bring the local library in line.");
    return;
  }

  const columns = readLocalColumns(stack.DB_URL);
  const tables: MirrorTable[] = [];
  for (const t of LIBRARY_TABLES) {
    const local = columns.get(t.table);
    if (!local) throw new Error(`The local stack has no ${t.table}. Is it migrated? Try \`npm run db:reset\`.`);
    const rows = await remoteRows(remote, key, t.table, "filter" in t ? t.filter : "", t.key);
    tables.push({ table: t.table, key: t.key, prune: t.prune, identity: "identity" in t ? t.identity : undefined, retire: "retire" in t ? t.retire : undefined, rows, columns: local });
    console.log(`Read ${rows.length} ${t.table} rows from production.`);
  }

  // The rows go through a file rather than an argument: the monster stat blocks
  // alone are far larger than a command line may be.
  const dir = mkdtempSync(join(tmpdir(), "grimoire-library-"));
  const file = join(dir, "mirror.sql");
  try {
    writeFileSync(file, buildMirrorSql(tables, `lib_${randomBytes(6).toString("hex")}`), { mode: 0o600 });
    const psql = psqlInvocation(stack.DB_URL, ["-q", "-v", "ON_ERROR_STOP=1"], localPsql(), file);
    execFileSync(psql.command, psql.args, {
      input: psql.input,
      stdio: [psql.input === undefined ? "ignore" : "pipe", "ignore", "pipe"],
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const packs = tables.find((t) => t.table === "library_tile_packs")?.rows as unknown as PackRow[] | undefined;
  if (!packs) throw new Error("library_tile_packs is missing from LIBRARY_TABLES.");
  console.log(`Copied ${await copyPackFiles(packs)} tile pack files into the local bucket.`);

  for (const [i, t] of tables.entries()) {
    const source = LIBRARY_TABLES[i];
    const total = localCount(stack.DB_URL, t.table, "filter" in source ? source.filter : "");
    const extra = total - t.rows.length;
    console.log(`${t.table.padEnd(32)} ${total} locally${extra > 0 ? ` (${extra} local-only, kept)` : ""}`);
  }
  console.log("\nThe local library now matches production. Local-only rows stay until the next `npm run db:pull`.");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
