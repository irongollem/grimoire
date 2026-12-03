import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const SCHEMA = join(__dirname, "..", "..", "supabase", "schema");

/** Text of a file in the generated schema snapshot (`supabase/schema/<path>`). */
export function schemaFile(path: string): string {
  const full = join(SCHEMA, path);
  if (!existsSync(full)) throw new Error(`schema snapshot has no ${path}`);
  return readFileSync(full, "utf8");
}

/** The text of a table's snapshot file: columns, constraints, defaults, triggers, policies. */
export function tableSql(table: string): string {
  return schemaFile(`public/tables/${table}.sql`);
}

/** The body between the dollar quotes of `schema.name` (a single definition; overloads must be named `name__argtypes`). */
export function functionBody(qualifiedName: string): string {
  const [schema, name] = qualifiedName.split(".");
  if (!schema || !name) throw new Error(`functionBody wants schema.name, got ${qualifiedName}`);
  const dir = join(SCHEMA, schema, "functions");
  const exact = `${name}.sql`;
  const files = readdirSync(dir).filter((f) => f === exact || f.startsWith(`${name}__`));
  if (files.length === 0) throw new Error(`schema snapshot has no function ${qualifiedName}`);
  if (files.length > 1 && !files.includes(exact)) throw new Error(`${qualifiedName} has several overloads: ${files.join(", ")}`);
  const text = readFileSync(join(dir, files.includes(exact) ? exact : files[0]!), "utf8");
  const m = text.match(/AS (\$[A-Za-z_]*\$)([\s\S]*?)\1;/);
  if (!m) throw new Error(`no dollar-quoted body in ${qualifiedName}`);
  return m[2]!;
}

/** The rows a fresh database holds for a table (`schema.table`), as seeded by the migrations. */
export function seededRows<T>(table: string): T[] {
  const rows: unknown = JSON.parse(schemaFile(`rows/${table}.json`));
  if (!Array.isArray(rows)) throw new Error(`rows/${table}.json is not an array`);
  return rows as T[];
}

/** The system prompt a fresh database holds for a generator (`ai_system_prompts.content`). */
export function seededPrompt(generatorType: string): string {
  const row = seededRows<{ generator_type: string; content: string }>("public.ai_system_prompts").find((r) => r.generator_type === generatorType);
  if (!row) throw new Error(`no ai_system_prompts row for ${generatorType}`);
  return row.content;
}
