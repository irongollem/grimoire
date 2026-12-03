// PostgREST applies a mutation's `or` filter a second time, to the rows the mutation returns (the outer SELECT over
// `pgrst_source` in the statement it builds; plain filters such as `eq`, `in` and `is` are not repeated). So an
// update or delete that is filtered with `.or()` on a column it writes, and that asks for rows back with `.select()`,
// either fails with 42703 (the column is not among the returned ones) or returns nothing for the row it just changed.
//
// It broke every AI-table turn once `agent-turn` claimed a sitting that way (`turnRun.begin`, 3 Dec 2026), and the
// Meshy poller's lease claim the same way; no unit test sees it, because only PostgREST does it. Claim with
// `{ count: "exact" }` and read the row back by a plain filter instead.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..");

/** Each `.update(` / `.delete(` chain, up to the end of its statement, that has both `.or(` and `.select(`. */
export function orMutationsReturningRows(source: string): string[] {
  const found: string[] = [];
  for (const match of source.matchAll(/\.(update|delete)\(/g)) {
    const end = source.indexOf(";", match.index);
    const chain = source.slice(match.index, end === -1 ? undefined : end);
    if (chain.includes(".or(") && chain.includes(".select(")) found.push(chain.split("\n")[0].trim());
  }
  return found;
}

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : sources(path);
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") ? [path] : [];
  });
}

describe("a mutation filtered with .or() never returns rows (PostgREST repeats the filter on them)", () => {
  it("finds the shape that broke the AI table's turn claim", () => {
    const broken = `await admin.from("agent_sessions").update({ turn_started_at: now }).eq("id", id)
      .or(\`turn_started_at.is.null,turn_started_at.lt.\${stale}\`).select("id");`;
    expect(orMutationsReturningRows(broken)).toHaveLength(1);
  });

  it("lets the counted claim and a plain-filtered update through", () => {
    const counted = `await admin.from("agent_sessions").update({ a: 1 }, { count: "exact" }).eq("id", id).or("a.is.null");
      const { data } = await admin.from("x").select("id").or("a.is.null");
      await admin.from("y").update({ b: 2 }).eq("id", id).is("b", null).select("id");`;
    expect(orMutationsReturningRows(counted)).toEqual([]);
  });

  it("no edge function does it", () => {
    const offenders = sources(ROOT).flatMap((file) =>
      orMutationsReturningRows(readFileSync(file, "utf8")).map((chain) => `${relative(ROOT, file)}: ${chain}`),
    );
    expect(offenders).toEqual([]);
  });
});
