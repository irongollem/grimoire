/**
 * The audit's numbers, from `public.usage_counters` rows (#1437 d1). Pure, so the
 * floor and the ratios are tested; scripts/usage-report.ts only reads and prints.
 *
 * A cell under FLOOR is never shown, however it is asked for: the table is
 * anonymous by construction, but at this scale a cell of one or two is still
 * "somebody used it". The floor is per (week, kind, name, lens) cell, exactly as
 * `get_usage_counters` applies it, and it is applied BEFORE anything is summed, so
 * no printed split (dm 1, player 4) can reveal a cell the RPC would hide.
 */
export const FLOOR = 5;

export interface CounterRow {
  week: string;
  kind: "route" | "action" | "rage_click" | "dead_click";
  name: string;
  lens: "dm" | "player";
  n: number;
}

export interface ReportLine {
  name: string;
  dm: number;
  player: number;
  total: number;
}

export interface UsageReport {
  routes: ReportLine[];
  actions: ReportLine[];
  /** Click signals per 1,000 views of the same route; routes under the floor in views are left out. */
  frustration: { name: string; views: number; rage: number; dead: number; ragePer1000: number; deadPer1000: number }[];
}

function sumBy(rows: CounterRow[], kind: CounterRow["kind"]): Map<string, { dm: number; player: number }> {
  const out = new Map<string, { dm: number; player: number }>();
  for (const r of rows) {
    if (r.kind !== kind) continue;
    const cell = out.get(r.name) ?? { dm: 0, player: 0 };
    cell[r.lens] += r.n;
    out.set(r.name, cell);
  }
  return out;
}

function lines(sums: Map<string, { dm: number; player: number }>): ReportLine[] {
  return [...sums.entries()]
    .map(([name, c]) => ({ name, dm: c.dm, player: c.player, total: c.dm + c.player }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

export function buildReport(allRows: CounterRow[]): UsageReport {
  const rows = allRows.filter((r) => r.n >= FLOOR);
  const routeSums = sumBy(rows, "route");
  const rage = sumBy(rows, "rage_click");
  const dead = sumBy(rows, "dead_click");
  const total = (c?: { dm: number; player: number }) => (c ? c.dm + c.player : 0);

  const frustration = [...routeSums.entries()]
    .map(([name, c]) => {
      const views = c.dm + c.player;
      const r = total(rage.get(name));
      const d = total(dead.get(name));
      return {
        name,
        views,
        rage: r,
        dead: d,
        ragePer1000: Math.round((r / views) * 10000) / 10,
        deadPer1000: Math.round((d / views) * 10000) / 10,
      };
    })
    .filter((f) => f.rage > 0 || f.dead > 0)
    .sort((a, b) => b.ragePer1000 + b.deadPer1000 - (a.ragePer1000 + a.deadPer1000));

  return { routes: lines(routeSums), actions: lines(sumBy(rows, "action")), frustration };
}

export function formatReport(report: UsageReport, weeks: number): string {
  const table = (title: string, ls: ReportLine[]) =>
    [`${title} (last ${weeks} weeks)`, ...ls.map((l) => `  ${String(l.total).padStart(7)}  dm ${String(l.dm).padStart(6)}  player ${String(l.player).padStart(6)}  ${l.name}`), ""].join("\n");
  const frustration = [
    `Click signals per 1,000 views`,
    ...report.frustration.map(
      (f) => `  rage ${String(f.ragePer1000).padStart(6)}  dead ${String(f.deadPer1000).padStart(6)}  (${f.views} views)  ${f.name}`,
    ),
    "",
  ].join("\n");
  return [table("Screens", report.routes), table("Actions", report.actions), frustration].join("\n");
}
