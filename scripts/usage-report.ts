/**
 * Prints the audit's numbers from the anonymous usage counters (#1437 d1): which
 * screens and named actions are used, and where clicks rage or go dead, per 1,000
 * views. Read-only; cells under 5 are never printed (scripts/lib/usageReport.ts).
 * Pointing it at production is the maintainer's to do.
 *
 * Usage:  npm run usage:report -- --weeks 8
 */
import { parseArgs } from "node:util";
import { isCliEntry } from "./lib/cli.ts";
import { createServiceClient, requireEnv } from "./lib/seed-helpers.ts";
import { buildReport, formatReport, type CounterRow } from "./lib/usageReport.ts";

const PAGE = 1000;

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { weeks: { type: "string", default: "8" } } });
  const weeks = Number(values.weeks);
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 26) throw new Error("--weeks must be a whole number from 1 to 26");

  const client = createServiceClient(requireEnv());
  const since = new Date(Date.now() - weeks * 7 * 86_400_000).toISOString().slice(0, 10);
  const rows: CounterRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client
      .from("usage_counters")
      .select("week, kind, name, lens, n")
      .gte("week", since)
      .order("week", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...(data as CounterRow[]).map((r) => ({ ...r, n: Number(r.n) })));
    if (data.length < PAGE) break;
  }
  console.log(formatReport(buildReport(rows), weeks));
}

if (isCliEntry(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
