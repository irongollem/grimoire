import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every column an Edge Function writes by name must exist. The functions talk to PostgREST through an untyped client,
 * so a write naming a column the table does not have passes vue-tsc, vitest (whose fakes take any row) and the build,
 * and fails only in production, where it is usually caught and logged rather than surfaced. That happened from
 * 2 Dec 2026: `agent-leave` inserted its sitting note with `category: "session"`, a column `notes` no longer has,
 * so every sitting left behind wrote no note and the next one opened as if nothing had happened.
 *
 * This reads each `.from("<table>").insert|update|upsert({ ... })` whose argument is an object literal and checks its
 * top-level keys against `TABLE_COLUMNS`, generated from the database by `npm run db:types`. A row built elsewhere and
 * passed by name is not seen; a spread inside the literal is skipped, and its other keys are still checked.
 */
const ROOT = process.cwd();
const FUNCTIONS = resolve(ROOT, "supabase/functions");

function tableColumns(): Map<string, Set<string>> {
  const source = readFileSync(join(ROOT, "src/lib/campaign/tableColumns.generated.ts"), "utf8");
  const tables = new Map<string, Set<string>>();
  for (const match of source.matchAll(/^\s+(\w+): "([^"]*)",?$/gm)) tables.set(match[1], new Set(match[2].split(" ")));
  return tables;
}

function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

function* sourceFiles(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* sourceFiles(path);
    else if (path.endsWith(".ts") && !/\.(test|spec|fixtures)\.ts$/.test(path)) yield path;
  }
}

/** The text between the brace at `open` and its partner, or null when the braces never close. */
function bracedBody(source: string, open: number): string | null {
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    const ch = source[i];
    if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return source.slice(open + 1, i);
  }
  return null;
}

/** The literal's own keys: `name: value` and shorthand `name`, never a key of a nested object, never a spread. */
function topLevelKeys(body: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let current = "";
  for (const ch of body) {
    if (quote !== null) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'" || ch === "`") quote = ch;
    else if ("{[(".includes(ch)) depth++;
    else if ("}])".includes(ch)) depth--;
    if (depth === 0 && quote === null && ch === ",") {
      parts.push(current);
      current = "";
    } else current += ch;
  }
  parts.push(current);
  const keys: string[] = [];
  for (const part of parts) {
    const key = part.trim().match(/^["']?(\w+)["']?\s*(?::|$)/);
    if (key) keys.push(key[1]);
  }
  return keys;
}

/** "file: table.column" for each written column the table lacks. */
function unknownWrites(): string[] {
  const columns = tableColumns();
  const found: string[] = [];
  for (const file of sourceFiles(FUNCTIONS)) {
    const source = withoutComments(readFileSync(file, "utf8"));
    for (const match of source.matchAll(/\.from\("(\w+)"\)\s*\.(?:insert|update|upsert)\(\s*\{/g)) {
      const known = columns.get(match[1]);
      if (known === undefined) continue;
      const body = bracedBody(source, match.index + match[0].length - 1);
      if (body === null) continue;
      for (const key of topLevelKeys(body)) {
        if (!known.has(key)) found.push(`${relative(ROOT, file)}: ${match[1]}.${key}`);
      }
    }
  }
  return found;
}

describe("Edge Function writes", () => {
  it("name only columns their table has", () => {
    expect(unknownWrites()).toEqual([]);
  });

  it("reads a literal's own keys, not a nested object's or a string's", () => {
    expect(topLevelKeys(` a: 1, b: { c: 2 }, d, "e": "x, f: 1", ...rest, g: fn(h, i) `)).toEqual(["a", "b", "d", "e", "g"]);
  });
});
