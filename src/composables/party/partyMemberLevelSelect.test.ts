import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";

/**
 * `PartyMember.level` is a computed field (`public.level(party_members)`, #1291 wave 2), and PostgREST leaves
 * computed fields out of `*`. A full-row read that says `*` without naming `level` returns rows the type calls
 * level-N characters but whose `level` is undefined: "Lv undefined" on screen, NaN in the level-up arithmetic, and
 * a max-level guard that never fires. TypeScript cannot see it, because every reader casts to `PartyMember`. So the
 * rule is held here, over the source: every `*` read of a party member, direct or embedded, names `level`.
 * `proficiency_bonus` is the same kind of field (`public.proficiency_bonus(party_members)`, #911 wave 2a), and a row
 * read without it gives NaN in every roll and DC. `origin_grants` (wave 5a) is what the species, subrace and background grant:
 * without it a character has no traits. `unspent_levels` and `level_choices` (#1298) are computed from the character's
 * `level_grants`: a row read without them has no levels to spend and no history to take back. `rule_effects` (#911 wave 7) is what
 * the table's custom rules do to the character now: a row read without it rolls, walks and counts as if no rule applied. The rule covers every name.
 */
const ROOTS = ["src", "supabase/functions"];
const SOURCE = new Set([".ts", ".vue"]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === "node_modules") return [];
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return SOURCE.has(extname(name)) && !name.endsWith(".test.ts") ? [path] : [];
  });
}

/** The column lists of every read of `party_members`, with the line each starts on. */
function partyMemberSelects(text: string): { columns: string; line: number }[] {
  const found: { columns: string; line: number }[] = [];
  const lineOf = (index: number) => text.slice(0, index).split("\n").length;
  // A direct read: `.from("party_members")` and the `.select(...)` of that same chain (before the next `.from(` or `;`).
  for (const m of text.matchAll(/\.from\(\s*["'`]party_members["'`]\s*\)/g)) {
    const rest = text.slice(m.index + m[0].length);
    const end = rest.search(/;|\.from\(/);
    const chain = end === -1 ? rest : rest.slice(0, end);
    const select = /\.select\(\s*(?:(["'`])([\s\S]*?)\1)?\s*[,)]/.exec(chain);
    if (select) found.push({ columns: select[2] ?? "", line: lineOf(m.index) });
  }
  // An embed: `party_members(...)`, `alias:party_members(...)` or `party_members!fk(...)` inside another select.
  for (const m of text.matchAll(/party_members(?:!\w+)?\(([^()]*)\)/g)) {
    found.push({ columns: m[1], line: lineOf(m.index) });
  }
  return found;
}

const COMPUTED = ["level", "proficiency_bonus", "origin_grants", "spell_slots", "unspent_levels", "level_choices", "rule_effects"];

/** A read returns whole rows when it says `*` or names no columns at all (`.select()`). */
function dropsLevel(columns: string): boolean {
  const list = columns.split(",").map((c) => c.trim());
  const whole = columns.trim() === "" || list.includes("*");
  return whole && COMPUTED.some((name) => !list.includes(name));
}

describe("party member reads select the computed level, proficiency_bonus, origin_grants, spell_slots, unspent_levels, level_choices and rule_effects (#1291, #911, #1298)", () => {
  it("flags a whole-row read that leaves level, spell_slots or the held levels out, and passes one that names them", () => {
    const reads = (text: string) => partyMemberSelects(text).map((s) => dropsLevel(s.columns));
    expect(reads(`supabase.from("party_members").select("*").eq("id", id);`)).toEqual([true]);
    expect(reads(`supabase.from("party_members").insert(row).select().single();`)).toEqual([true]);
    expect(reads(`supabase.from("items").select("*, owner:party_members(*)");`)).toEqual([true]);
    expect(reads(`supabase.from("party_members").select("*, level, proficiency_bonus, origin_grants, spell_slots, unspent_levels, level_choices, rule_effects").eq("id", id);`)).toEqual([false]);
    expect(reads(`supabase.from("party_members").select("*, level").eq("id", id);`)).toEqual([true]);
    expect(reads(`supabase.from("party_members").select("id, name");`)).toEqual([false]);
  });

  it("every whole-row read in the app and the edge functions names level, proficiency_bonus, origin_grants, spell_slots, unspent_levels, level_choices and rule_effects", () => {
    const offenders = ROOTS.flatMap((root) =>
      sourceFiles(root).flatMap((file) =>
        partyMemberSelects(readFileSync(file, "utf8"))
          .filter((s) => dropsLevel(s.columns))
          .map((s) => `${relative(process.cwd(), file)}:${s.line}`),
      ),
    );
    expect(offenders).toEqual([]);
  });
});
