import type { NumericMetric, ResultsFile, StepResult } from "./results";

/**
 * Counts, and the JavaScript a cold start downloads (`SIZE_METRICS`, for the steps that name it): both are decided by the
 * code under test. Times, and the bytes of an answer, move with the machine. Fonts and images are left out too: whether a web
 * font or the loading flag's image loads inside the window depends on what is
 * painted while it is open, so `totalRequests` moved by one between runs of the
 * same commit (#1146). `codeRequests` (chunks and stylesheets) is the number
 * that rises when the chunk graph fragments again (#999 2.14).
 */
export const GATED_METRICS = ["apiRequests", "codeRequests", "serialDepth"] as const satisfies readonly NumericMetric[];
/**
 * Gated only where budgets.json gives the step one (a warm step downloads none). The built files are the same in every run of a
 * commit, so the median is any run; a few kilobytes of headroom keep a rename or a dependency's patch from asking for an edit.
 */
export const SIZE_METRICS = ["jsBytes"] as const satisfies readonly NumericMetric[];
export type GatedMetric = (typeof GATED_METRICS)[number] | (typeof SIZE_METRICS)[number];

/**
 * How the runs of a step become the one number compared to its ceiling, and how
 * far below the ceiling a run may land before the report asks for it to be lowered.
 *
 * The request counts are the same in every run, so the median is any run.
 *
 * Serial depth is not. Under the CPU throttle the page issues one burst of
 * parallel requests over a few hundred milliseconds, so a late member can start
 * after an early one has finished and is counted a wave deeper (dm-cold has read
 * 4 to 7 on one commit, #1146). Timing only ever adds links that way: a request
 * that waits on another always starts after it. So the shallowest run is the
 * closest to the real chain, and a real new wave deepens every run, the
 * shallowest included. Even the minimum of three runs read 4 to 6 on dm-cold
 * across main, which is the headroom: a depth budget is the deepest main has
 * measured, and only a run more than `headroom` below it is a real improvement.
 * Most of that spread came from a round trip shorter than the render's stalls;
 * the profile's hold is now long enough that it should not (#1269, README "Profile").
 */
export const GATES: Record<GatedMetric, { combine: "median" | "min"; headroom: number }> = {
  apiRequests: { combine: "median", headroom: 0 },
  codeRequests: { combine: "median", headroom: 0 },
  serialDepth: { combine: "min", headroom: 2 },
  // Bytes have a proportional headroom instead, the 2% in `suggestedCeiling`.
  jsBytes: { combine: "median", headroom: 0 },
};

/**
 * How many code files a step may fetch over its `codeRequests` budget before the check fails (the one place this lives;
 * `perf:code` reads it too). Within it the check warns and passes. Why: a new file is often only a shared chunk crossing the
 * 8 kB inline threshold, and over HTTP/2 a few small files cost little next to bytes and API round trips. Every other
 * metric is strict: bytes, API requests, serial depth and times get no tolerance.
 */
export const CODE_REQUESTS_TOLERANCE = 3;

/** The tolerance over budget a metric gets before it fails: only `codeRequests` has one. */
export function toleranceFor(metric: GatedMetric): number {
  return metric === "codeRequests" ? CODE_REQUESTS_TOLERANCE : 0;
}

/**
 * The ceiling to write when a byte metric lands under budget: the measured value plus about 2%, rounded up to a kilobyte, so the
 * next harmless change (a rename, a dependency patch) does not trip it. Counts suggest the measured value as it is.
 */
export function suggestedCeiling(metric: GatedMetric, actual: number): number {
  if (metric === "jsBytes") return Math.ceil((actual * 1.02) / 1_000) * 1_000;
  return actual + GATES[metric].headroom;
}

/** Each run's value of a metric, leaving out runs that did not record it (a file written before the metric existed). */
function runValues(step: StepResult, metric: GatedMetric): number[] {
  return step.runs.map((run): unknown => run[metric]).filter((value): value is number => typeof value === "number");
}

/**
 * The number a step is judged on; null when no run measured it. A metric absent from an older results file is
 * null too, never `undefined`, which would compare false both ways and pass every budget.
 */
export function gatedValue(step: StepResult, metric: GatedMetric): number | null {
  if (GATES[metric].combine === "min") {
    const measured = runValues(step, metric);
    return measured.length === 0 ? null : Math.min(...measured);
  }
  const value: number | null | undefined = step.median[metric];
  return value === undefined ? null : value;
}

/** journey -> step label -> metric -> ceiling. */
export interface Budgets {
  journeys: Record<string, Record<string, Record<(typeof GATED_METRICS)[number], number> & Partial<Record<(typeof SIZE_METRICS)[number], number>>>>;
}

export interface Breach {
  journey: string;
  step: string;
  metric: GatedMetric;
  budget: number;
  actual: number;
  /** Every run's value, so a reader can tell one deep run from a step that got deeper. */
  runs: number[];
  /** For an improvement: the ceiling to write into budgets.json (the value plus the metric's headroom). */
  suggested: number;
}

export interface BudgetReport {
  breaches: Breach[];
  /** Over budget by no more than the metric's tolerance (`codeRequests` only): warned about, never a failure. */
  warnings: Breach[];
  /** Measured far enough below budget that the suggested ceiling is lower than it: the budget should be lowered in the same change. */
  improvements: Breach[];
  /** Budgeted but not measured (skipped, not selected, or never ran): no data, never a failure. */
  noData: string[];
  /** Steps a run produced that no budget covers; a new journey should get one. */
  unbudgeted: string[];
  /** Budgeted steps that a journey which did run no longer produces: the journey changed shape. */
  missingSteps: string[];
}

/**
 * Compares a results file to the budgets.
 *
 * A skipped journey (CI has no seated player fixture) and a journey absent from
 * the results are "no data": the gate cannot judge what it did not measure, and
 * failing there would make the gate unrunnable on partial runs. A budgeted step
 * missing from a journey that DID run is different (the journey was reshaped
 * behind the gate's back) and counts as a failure, reported in `missingSteps`.
 */
export function checkBudgets(results: ResultsFile, budgets: Budgets): BudgetReport {
  const report: BudgetReport = { breaches: [], warnings: [], improvements: [], noData: [], unbudgeted: [], missingSteps: [] };
  for (const [journeyName, steps] of Object.entries(budgets.journeys)) {
    const journey = results.journeys.find((j) => j.journey === journeyName);
    if (journey === undefined) {
      report.noData.push(`${journeyName}: not in this run`);
      continue;
    }
    if (journey.status === "skipped") {
      report.noData.push(`${journeyName}: skipped (${journey.skipReason ?? "no reason recorded"})`);
      continue;
    }
    for (const [stepLabel, metrics] of Object.entries(steps)) {
      const step = journey.steps.find((s) => s.label === stepLabel);
      if (step === undefined) {
        report.missingSteps.push(`${journeyName} ${stepLabel}`);
        continue;
      }
      for (const metric of [...GATED_METRICS, ...SIZE_METRICS.filter((m) => metrics[m] !== undefined)]) {
        const actual = gatedValue(step, metric);
        if (actual === null) {
          report.missingSteps.push(`${journeyName} ${stepLabel}: ${metric} was not measured`);
          continue;
        }
        const budget: unknown = metrics[metric];
        // budgets.json is hand-edited: a missing or mistyped ceiling must fail
        // loudly, not compare against undefined and pass every time.
        if (typeof budget !== "number" || !Number.isFinite(budget)) {
          report.missingSteps.push(`${journeyName} ${stepLabel}: no numeric ${metric} budget`);
          continue;
        }
        const row = { journey: journeyName, step: stepLabel, metric, budget, actual, runs: runValues(step, metric), suggested: suggestedCeiling(metric, actual) };
        if (actual > budget + toleranceFor(metric)) report.breaches.push(row);
        else if (actual > budget) report.warnings.push(row);
        // Asked only when the ceiling it would suggest is lower: a byte budget within 2% of the value once drew
        // "lower budgets.json" with a new budget above the old one (931599 against 940000 suggested 951000, #1437).
        else if (row.suggested < budget) report.improvements.push(row);
      }
    }
    for (const step of journey.steps) {
      if (steps[step.label] === undefined) report.unbudgeted.push(`${journeyName} ${step.label}`);
    }
  }
  for (const journey of results.journeys) {
    if (journey.status === "ok" && budgets.journeys[journey.journey] === undefined) report.unbudgeted.push(`${journey.journey} (whole journey)`);
  }
  return report;
}

export function isFailure(report: BudgetReport): boolean {
  return report.breaches.length > 0 || report.missingSteps.length > 0;
}

function name(row: Breach): string {
  return row.step === row.journey ? row.journey : `${row.journey} ${row.step}`;
}

function table(rows: readonly Breach[], last: { header: string; pick: (row: Breach) => string }): string[] {
  const widths = { name: Math.max(7, ...rows.map((r) => name(r).length)), metric: Math.max(6, ...rows.map((r) => r.metric.length)) };
  const judged = (r: Breach) => `${r.actual}${GATES[r.metric].combine === "min" ? " (min)" : ""}`;
  return [
    `  ${"journey".padEnd(widths.name)}  ${"metric".padEnd(widths.metric)}  budget  ${"actual".padStart(10)}  ${last.header}`,
    ...rows.map(
      (r) => `  ${name(r).padEnd(widths.name)}  ${r.metric.padEnd(widths.metric)}  ${String(r.budget).padStart(6)}  ${judged(r).padStart(10)}  ${last.pick(r)}`,
    ),
  ];
}

const RUNS_COLUMN = { header: "runs", pick: (r: Breach) => r.runs.join(" ") };
const SUGGESTED_COLUMN = { header: "new budget", pick: (r: Breach) => String(r.suggested) };

export function formatBudgetReport(report: BudgetReport): string {
  const lines: string[] = [];
  if (report.breaches.length > 0) lines.push("OVER BUDGET", ...table(report.breaches, RUNS_COLUMN), "");
  if (report.warnings.length > 0) {
    lines.push(
      `WARNING: code files over budget, within the +${CODE_REQUESTS_TOLERANCE} tolerance (not a failure; run npm run perf:code to name the new files)`,
      ...table(report.warnings, RUNS_COLUMN),
      "",
    );
  }
  if (report.missingSteps.length > 0) lines.push("BUDGETED BUT NOT PRODUCED (the journey changed shape; update budgets.json)", ...report.missingSteps.map((m) => `  ${m}`), "");
  if (report.improvements.length > 0) {
    lines.push("BELOW BUDGET: lower budgets.json to the new value in this same change", ...table(report.improvements, SUGGESTED_COLUMN), "");
  }
  if (report.unbudgeted.length > 0) lines.push("no budget yet (add one to budgets.json)", ...report.unbudgeted.map((m) => `  ${m}`), "");
  if (report.noData.length > 0) lines.push("no data (not a failure)", ...report.noData.map((m) => `  ${m}`), "");
  lines.push(isFailure(report) ? "budgets: FAILED" : "budgets: ok");
  return lines.join("\n");
}
