import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";

/**
 * `CharacterClass.class_feature_map` and `subclass_feature_map` are computed fields (`public.class_feature_map`,
 * #911 wave 2b), and PostgREST leaves computed fields out of `*`. A whole-row read of `character_classes` that does not
 * name both returns rows the type calls complete but whose maps are undefined: the class grants no feature, so Jack of
 * All Trades and Wild Shape vanish without an error. TypeScript cannot see it, because every reader casts to
 * `CharacterClass`. Same rule, and same approach, as `partyMemberLevelSelect.test.ts`.
 */
const ROOTS = ["src", "supabase/functions"];
const SOURCE = new Set([".ts", ".vue"]);
const COMPUTED = ["class_feature_map", "subclass_feature_map"];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === "node_modules") return [];
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return SOURCE.has(extname(name)) && !name.endsWith(".test.ts") ? [path] : [];
  });
}

/** The column lists of every read of `character_classes`, direct or embedded, with the line each starts on. */
function classSelects(text: string): { columns: string; line: number }[] {
  const found: { columns: string; line: number }[] = [];
  const lineOf = (index: number) => text.slice(0, index).split("\n").length;
  for (const m of text.matchAll(/\.from\(\s*["'`]character_classes["'`]\s*\)/g)) {
    const rest = text.slice(m.index + m[0].length);
    const end = rest.search(/;|\.from\(/);
    const chain = end === -1 ? rest : rest.slice(0, end);
    const select = /\.select\(\s*(?:(["'`])([\s\S]*?)\1)?\s*[,)]/.exec(chain);
    if (select) found.push({ columns: select[2] ?? "", line: lineOf(m.index) });
  }
  for (const m of text.matchAll(/character_classes(?:!\w+)?\(([^()]*)\)/g)) {
    found.push({ columns: m[1], line: lineOf(m.index) });
  }
  return found;
}

/** A read returns whole rows when it says `*` or names no columns at all (`.select()`), and then must name both maps. */
function dropsMaps(columns: string): boolean {
  const list = columns.split(",").map((c) => c.trim());
  const whole = columns.trim() === "" || list.includes("*");
  return whole && COMPUTED.some((name) => !list.includes(name));
}

describe("class row reads select the computed feature maps (#911 wave 2b)", () => {
  // Bug: a new whole-row read that says `*` alone, so the maps arrive undefined.
  it("flags a whole-row read that leaves a map out, and passes one that names both", () => {
    const reads = (text: string) => classSelects(text).map((s) => dropsMaps(s.columns));
    expect(reads(`supabase.from("character_classes").select("*").eq("id", id);`)).toEqual([true]);
    expect(reads(`supabase.from("character_classes").update(u).eq("id", id).select().single();`)).toEqual([true]);
    expect(reads(`supabase.from("party_members").select("*, character_classes(*)");`)).toEqual([true]);
    expect(reads(`supabase.from("character_classes").select("*, class_feature_map").eq("id", id);`)).toEqual([true]);
    expect(reads(`supabase.from("character_classes").select("*, class_feature_map, subclass_feature_map");`)).toEqual([false]);
    expect(reads(`supabase.from("character_classes").select("class_name, levels");`)).toEqual([false]);
  });

  it("every whole-row read in the app and the edge functions names both maps", () => {
    const offenders = ROOTS.flatMap((root) =>
      sourceFiles(root).flatMap((file) =>
        classSelects(readFileSync(file, "utf8"))
          .filter((s) => dropsMaps(s.columns))
          .map((s) => `${relative(process.cwd(), file)}:${s.line}`),
      ),
    );
    expect(offenders).toEqual([]);
  });
});
