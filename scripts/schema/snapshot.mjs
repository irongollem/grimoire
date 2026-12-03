// Pure helpers for `npm run db:types` (#1328): no I/O, so they can be unit tested without a database.
import { createHash } from "node:crypto";

export const GENERATED_BY = "npm run db:types (scripts/schema/generate.mjs)";

/**
 * The Supabase CLI version CI pins, read from release.yml, the one place it lives. The generated output differs
 * between CLI versions, so a laptop must generate with the same one CI checks with. Every `supabase/setup-cli` step
 * must agree; a disagreement means the pin is no longer one fact, and it throws.
 */
export function pinnedCliVersion(workflowText) {
  const lines = workflowText.split("\n");
  const isStepStart = (line) => /^\s*-\s/.test(line);
  const versions = [];
  lines.forEach((line, i) => {
    if (!/\buses:\s*supabase\/setup-cli@/.test(line)) return;
    let from = i;
    while (from > 0 && !isStepStart(lines[from])) from--;
    let to = i + 1;
    while (to < lines.length && !isStepStart(lines[to])) to++;
    const version = lines.slice(from, to).join("\n").match(/^\s*version:\s*["']?([^\s"'#]+)["']?/m)?.[1];
    if (!version || !/^\d+\.\d+\.\d+/.test(version)) {
      throw new Error(`release.yml line ${i + 1}: a supabase/setup-cli step has no readable pinned version (got ${version ?? "none"})`);
    }
    versions.push(version);
  });
  if (versions.length === 0) throw new Error("release.yml has no supabase/setup-cli step with a pinned version");
  if (new Set(versions).size > 1) {
    throw new Error(`release.yml pins different Supabase CLI versions: ${[...new Set(versions)].join(", ")}`);
  }
  return versions[0];
}

/** Turns `[db.seed] enabled` off, and throws unless it is off afterwards: a seed that still runs replays real data. */
function disableSeed(text) {
  const header = text.match(/^\[db\.seed\][ \t]*$/m);
  if (!header) throw new Error("config.toml has no [db.seed] section: seed.sql would run into the throwaway stack");
  const start = header.index + header[0].length;
  const next = text.slice(start).search(/^\[[A-Za-z_.-]+\][ \t]*$/m);
  const end = next === -1 ? text.length : start + next;
  const body = text.slice(start, end).replace(/^(\s*)enabled\s*=\s*true\b/m, "$1enabled = false");
  if (!/^\s*enabled\s*=\s*false\b/m.test(body)) {
    throw new Error("could not turn [db.seed] enabled off in config.toml: seed.sql would run into the throwaway stack");
  }
  return text.slice(0, start) + body + text.slice(end);
}

/**
 * A copy of supabase/config.toml for a throwaway stack: its own project id (so its containers and volumes cannot
 * collide with the shared `grimoire` stack), free ports, and no seed files (the schema is what is being dumped).
 */
export function throwawayConfig(configText, projectId, ports) {
  let text = configText.replace(/^project_id\s*=.*$/m, `project_id = "${projectId}"`);
  if (!/^project_id\s*=/m.test(text)) throw new Error("config.toml has no project_id line to rewrite");
  text = disableSeed(text);
  if (/^\[(api|db|studio|inbucket|db\.pooler)\]/m.test(text)) {
    throw new Error("config.toml now declares a port section; throwawayConfig must override it instead of appending");
  }
  return `${text}
[api]
port = ${ports.api}

[db]
port = ${ports.db}
shadow_port = ${ports.shadow}

[db.pooler]
enabled = false

[studio]
enabled = false

[inbucket]
enabled = false
`;
}

const HEADER_RE = /^--\n-- Name: (.+); Type: (.+); Schema: (.+); Owner: (.*)\n--\n/gm;
const PRIMARY = { TABLE: "tables", "FOREIGN TABLE": "tables", VIEW: "views", "MATERIALIZED VIEW": "views", FUNCTION: "functions", PROCEDURE: "functions", AGGREGATE: "functions", TYPE: "types", DOMAIN: "types", SEQUENCE: "sequences" };
const RANK = { DEFAULT: 1, CONSTRAINT: 2, "CHECK CONSTRAINT": 2, INDEX: 3, "FK CONSTRAINT": 4, RULE: 5, TRIGGER: 5, "ROW SECURITY": 6, POLICY: 7, "SEQUENCE OWNED BY": 8, COMMENT: 9, ACL: 10 };

const unquote = (s) => s.replace(/"/g, "");
const bare = (qualified) => unquote(qualified).split(".").pop();

/** `public.f(a integer, b text)` or `f(a integer)` -> { name, args }. */
function parseSignature(text) {
  const open = text.indexOf("(");
  const head = open === -1 ? text : text.slice(0, open);
  return { name: bare(head), args: open === -1 ? "" : text.slice(open + 1, text.lastIndexOf(")")) };
}

const key = (schema, name) => `${schema}.${name}`;

/** Splits an argument list at its top-level commas (a type can hold commas: numeric(10,2)). */
function splitArgs(args) {
  const out = [];
  let depth = 0;
  let current = "";
  for (const ch of args) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      out.push(current.trim());
      current = "";
    } else current += ch;
  }
  if (current.trim() !== "") out.push(current.trim());
  return out;
}

/**
 * pg_dump names a function by its argument TYPES in its own header (`f(uuid, numeric)`) but writes the argument
 * NAMES too in the comment and grant statements about it (`f(p_id uuid, p_n numeric)`). `typed` is the former,
 * `named` the latter; they are the same signature when every named argument ends in the matching type.
 */
export function sameSignature(typed, named) {
  const types = splitArgs(typed);
  const full = splitArgs(named).filter((a) => !a.startsWith("OUT ")); // the header lists inputs only
  return types.length === full.length && types.every((t, i) => full[i] === t || full[i].endsWith(` ${t}`));
}

/** The relation (table, view, sequence) or function a non-primary block belongs to, from its own SQL. */
function targetOf(header, sql) {
  const body = sql.replace(/^SET [^\n]*\n/gm, "");
  const patterns = [
    [/^ALTER (?:TABLE|VIEW|MATERIALIZED VIEW|SEQUENCE|FOREIGN TABLE) (?:ONLY )?(\S+)/m, "rel"],
    [/^CREATE (?:UNIQUE )?INDEX \S+ ON (?:ONLY )?(\S+)/m, "rel"],
    [/^CREATE (?:OR REPLACE )?(?:CONSTRAINT )?TRIGGER [\s\S]*? ON (\S+)/m, "rel"],
    [/^CREATE POLICY .+? ON (\S+)/m, "rel"],
    [/^CREATE (?:OR REPLACE )?RULE [\s\S]*? TO (\S+)/m, "rel"],
    [/^COMMENT ON (?:POLICY|TRIGGER|CONSTRAINT|RULE|INDEX) \S+ ON (\S+)/m, "rel"],
    [/^COMMENT ON COLUMN (\S+)\.\S+ IS/m, "rel"],
    [/^COMMENT ON (?:TABLE|VIEW|MATERIALIZED VIEW|SEQUENCE|FOREIGN TABLE|TYPE|DOMAIN) (\S+) IS/m, "rel"],
    [/^COMMENT ON (?:FUNCTION|PROCEDURE|AGGREGATE) (.+?) IS /m, "fn"],
    [/^(?:GRANT|REVOKE) [^\n]*? ON (?:TABLE |SEQUENCE |TYPE |DOMAIN )?(\S+) (?:TO|FROM) /m, "rel"],
    [/^(?:GRANT|REVOKE) [^\n]*? ON (?:FUNCTION|PROCEDURE|AGGREGATE) (.+?) (?:TO|FROM) /m, "fn"],
  ];
  for (const [re, kind] of patterns) {
    const m = body.match(re);
    if (!m) continue;
    if (kind === "fn") {
      const { name, args } = parseSignature(m[1]);
      return { kind: "fn", schema: header.schema, name, args };
    }
    // A column grant reads `GRANT SELECT(col) ON TABLE ...`; the relation is after ON, so the lazy match above holds.
    return { kind: "rel", schema: header.schema, name: bare(m[1]) };
  }
  return null;
}

/** File-safe form of a name or an argument list; unique names stay readable. */
function fileSafe(text) {
  return text.replace(/[^A-Za-z0-9_.-]+/g, "_").replace(/^_+|_+$/g, "");
}

/**
 * Splits the text of `pg_dump --schema-only --no-owner` for schemas `public` and `private` into one file per table
 * (with its constraints, indexes, triggers, policies, comments and grants), view, function, type and sequence.
 * Returns Map<relative path, file text>. Schema-level entries (schema comment and grants, default privileges) go to `_schema_level.sql`; anything else it cannot place throws.
 * Output depends only on the dump's content: no timestamps, no version lines, no pg_dump session tokens.
 */
export function splitDump(dumpText, generatedBy = GENERATED_BY) {
  const matches = [...dumpText.matchAll(HEADER_RE)];
  const blocks = matches.map((m, i) => {
    const end = i + 1 < matches.length ? matches[i + 1].index : dumpText.length;
    const sql = dumpText
      .slice(m.index + m[0].length, end)
      .replace(/^\\(?:un)?restrict .*$/gm, "") // pg_dump 17.6+ prints a random token here on every run
      .replace(/--\n-- PostgreSQL database dump complete\n--\n?/g, "")
      .replace(/^SET default_(?:tablespace|table_access_method) = [^\n]*;$/gm, "") // session state pg_dump emits between blocks
      .trim();
    return { index: i, name: m[1], type: m[2], schema: m[3], text: m[0] + sql, sql };
  });

  const functionsByName = new Map();
  for (const b of blocks) {
    if (PRIMARY[b.type] === "functions") {
      const sig = parseSignature(b.name);
      b.sig = sig;
      const k = key(b.schema, sig.name);
      functionsByName.set(k, (functionsByName.get(k) ?? 0) + 1);
    }
  }

  const files = new Map(); // path -> blocks
  const lowerSeen = new Map();
  const claim = (path, owner) => {
    const lower = path.toLowerCase();
    if (lowerSeen.has(lower) && lowerSeen.get(lower) !== owner) {
      throw new Error(`Two objects map to the same file on a case-insensitive disk: ${path} (${owner} and ${lowerSeen.get(lower)})`);
    }
    lowerSeen.set(lower, owner);
  };
  const place = (path, block) => {
    if (!files.has(path)) files.set(path, []);
    files.get(path).push(block);
  };

  const relPath = new Map(); // schema.name -> path (tables, views, sequences, types)
  const fnPaths = new Map(); // schema.name -> [{ args (types), path }]
  for (const b of blocks) {
    const folder = PRIMARY[b.type];
    if (!folder) continue;
    let path;
    if (folder === "functions") {
      const overloaded = functionsByName.get(key(b.schema, b.sig.name)) > 1;
      let file = fileSafe(b.sig.name);
      if (overloaded) {
        const args = fileSafe(b.sig.args).slice(0, 60);
        file += `__${args}${args.length === 60 ? `_${createHash("sha1").update(b.sig.args).digest("hex").slice(0, 8)}` : ""}`;
      }
      path = `${b.schema}/functions/${file}.sql`;
      const k = key(b.schema, b.sig.name);
      fnPaths.set(k, [...(fnPaths.get(k) ?? []), { args: b.sig.args, path }]);
    } else {
      const name = bare(b.name);
      path = `${b.schema}/${folder}/${fileSafe(name)}.sql`;
      relPath.set(key(b.schema, name), path);
    }
    claim(path, b.name);
    place(path, b);
  }

  for (const b of blocks) {
    if (PRIMARY[b.type]) continue;
    const t = targetOf(b, b.sql);
    let path = null;
    if (t?.kind === "rel") path = relPath.get(key(t.schema, t.name)) ?? null;
    if (t?.kind === "fn") path = fnPaths.get(key(t.schema, t.name))?.find((f) => sameSignature(f.args, t.args))?.path ?? null;
    if (!path && b.schema !== "-" && b.type !== "DEFAULT ACL") {
      throw new Error(`Could not place "${b.name}" (${b.type}, schema ${b.schema}) with the object it belongs to; extend targetOf instead of letting it fall into _schema_level.sql`);
    }
    place(path ?? "_schema_level.sql", b);
  }

  const out = new Map();
  for (const [path, list] of files) {
    list.sort((a, c) => {
      const ra = PRIMARY[a.type] ? 0 : (RANK[a.type] ?? 11);
      const rc = PRIMARY[c.type] ? 0 : (RANK[c.type] ?? 11);
      if (ra !== rc) return ra - rc;
      if (a.name !== c.name) return a.name < c.name ? -1 : 1;
      return a.index - c.index;
    });
    const header = `-- GENERATED by ${generatedBy} from a fresh database with this checkout's migrations.\n-- Read-only: never edit, never apply. Change the schema with a migration, then regenerate.\n\n`;
    out.set(path, `${header}${list.map((b) => b.text).join("\n\n")}\n`);
  }
  return out;
}

/** Text written to src/types/database.generated.ts around the CLI's output. */
export function wrapTypes(cliOutput, generatedBy = GENERATED_BY) {
  return `// GENERATED by ${generatedBy} from a fresh database with this checkout's migrations.\n// Never edit by hand: change the schema with a migration, then regenerate and commit.\n\n${cliOutput.trimEnd()}\n`;
}

/**
 * src/lib/campaign/tableColumns.generated.ts: the columns of every table a row can be inserted with, read from the generated types'
 * `Insert` shapes (computed fields are in `Row` only, so they are not listed). An import keeps only these keys of a file's rows.
 */
export function tableColumnsModule(typesText, generatedBy = GENERATED_BY) {
  const start = typesText.search(/^  public: \{$/m);
  const tables = typesText.slice(start).match(/^    Tables: \{\n([\s\S]*?)^    \}$/m);
  if (start === -1 || tables === null) throw new Error("the generated types have no public Tables section");
  const lines = [];
  for (const [, name, body] of tables[1].matchAll(/^      (\w+): \{\n([\s\S]*?)^      \}$/gm)) {
    const insert = body.match(/^        Insert: \{\n([\s\S]*?)^        \}$/m);
    if (insert === null) throw new Error(`table ${name} has no Insert shape in the generated types`);
    const columns = [...insert[1].matchAll(/^          (\w+)\??: (.*)$/gm)].filter(([, , type]) => type !== "never").map(([, column]) => column);
    lines.push(`  ${name}: "${columns.join(" ")}",`);
  }
  return `// GENERATED by ${generatedBy} from src/types/database.generated.ts.\n// Never edit by hand: change the schema with a migration, then regenerate and commit.\n\n/** The columns of each table a row can be inserted with, separated by spaces. */\nexport const TABLE_COLUMNS: Readonly<Record<string, string>> = {\n${lines.join("\n")}\n};\n`;
}

/**
 * Rows the migrations seed and code mirrors, snapshotted beside the schema so a test reads the row as a fresh database
 * holds it rather than hunting for the newest migration that wrote it (#1324: the migration baseline folds those away).
 * Only the columns a mirror reads: ids and timestamps are minted per database and would differ on every regeneration.
 */
export const ROW_SNAPSHOTS = [
  { table: "public.ai_system_prompts", columns: ["generator_type", "label", "content"], orderBy: ["generator_type"] },
  { table: "private.world_link_types", columns: ["from_kind", "to_kind", "type", "is_symmetric"], orderBy: ["from_kind", "to_kind", "type"] },
];

/** The query that reads one snapshot's rows as a JSON array, in a stable order. */
export function rowSnapshotQuery({ table, columns, orderBy }) {
  const ident = /^[a-z_][a-z0-9_]*$/;
  for (const name of [...table.split("."), ...columns, ...orderBy]) {
    if (!ident.test(name)) throw new Error(`not a plain identifier: ${name}`);
  }
  const pairs = columns.map((c) => `'${c}', ${c}`).join(", ");
  return `select coalesce(json_agg(json_build_object(${pairs}) order by ${orderBy.join(", ")}), '[]') from ${table};`;
}

/** Where a snapshot's rows are written, under supabase/schema/. */
export function rowSnapshotPath({ table }) {
  return `rows/${table}.json`;
}
