import { describe, expect, it } from "vitest";
import { FOLD_AT, FOLD_BATCH, foldPlan, KEYSTONE_MAX, ledgerLines, memoryLayers, SUMMARY_KIND, summaryBlock, type LedgerRow } from "./memoryLayers";

// The design (#1021, 3 Dec 2026): a call carries the summary, every keystone, and every memory newer than the summary;
// once more than FOLD_AT are newer, the oldest FOLD_BATCH are folded in.

const minute = (n: number) => new Date(Date.UTC(2026, 11, 1, 0, n)).toISOString();
const mem = (n: number, over: Partial<LedgerRow> = {}): LedgerRow => ({ kind: "event", body: `m${n}`, created_at: minute(n), keystone: false, covers_until: null, ...over });
const summary = (coversMinute: number): LedgerRow => ({ kind: SUMMARY_KIND, body: "so far", created_at: minute(999), keystone: false, covers_until: minute(coversMinute) });
const bodies = (rows: LedgerRow[]) => rows.map((r) => r.body);

describe("memoryLayers", () => {
  // Bug: the goldfish (the 12 newest only), or a keystone dropped once it is old.
  it("carries every keystone however old, and only what is newer than the summary besides", () => {
    const rows = [mem(1, { keystone: true, kind: "promise" }), mem(2), mem(3), summary(3), mem(4), mem(5)];
    const layers = memoryLayers(rows);
    expect(layers.summary?.body).toBe("so far");
    expect(bodies(layers.keystones)).toEqual(["m1"]);
    expect(bodies(layers.recent)).toEqual(["m4", "m5"]);
    expect(bodies(ledgerLines(layers))).toEqual(["m1", "m4", "m5"]);
  });

  // Bug: a memory written at the very moment the summary covers counted as not yet folded, so it was told twice.
  it("counts a memory at the summary's mark as folded", () => {
    expect(bodies(memoryLayers([summary(3), mem(3), mem(4)]).recent)).toEqual(["m4"]);
  });

  it("sends the newest keystones past the cap and says how many it left out", () => {
    const rows = Array.from({ length: KEYSTONE_MAX + 2 }, (_, i) => mem(i, { keystone: true }));
    const layers = memoryLayers(rows);
    expect(layers.keystones).toHaveLength(KEYSTONE_MAX);
    expect(layers.keystones[0].body).toBe("m2");
    expect(layers.keystonesUnsent).toBe(2);
  });
});

describe("foldPlan", () => {
  const open = (count: number, over: (i: number) => Partial<LedgerRow> = () => ({})) => Array.from({ length: count }, (_, i) => mem(i + 1, over(i)));

  // The boundary: FOLD_AT memories newer than the summary are all still carried, one more folds.
  it.each([
    [FOLD_AT, false],
    [FOLD_AT + 1, true],
  ])("with %s unfolded memories a fold is due: %s", (count, due) => {
    expect(foldPlan(open(count)) !== null).toBe(due);
  });

  it("folds the oldest batch, and marks the summary at the last of them", () => {
    const plan = foldPlan(open(FOLD_AT + 1))!;
    expect(bodies(plan.fold)).toEqual(bodies(open(FOLD_BATCH)));
    expect(plan.coversUntil).toBe(minute(FOLD_BATCH));
  });

  // Bug: a keystone counted toward the fold, or folded into the summary and sent twice.
  it("leaves keystones and the summary out of the count and the fold", () => {
    const rows = [summary(0), ...open(FOLD_AT), mem(500, { keystone: true }), mem(501, { keystone: true })];
    expect(foldPlan(rows)).toBeNull();
  });

  // Bug: one turn's memories share a moment; folding only some of them moved the mark past the rest, which were then
  // neither in the summary nor sent.
  it("takes every memory written at the same moment as the last one folded", () => {
    const rows = open(FOLD_AT + 3, (i) => (i >= FOLD_BATCH - 1 && i <= FOLD_BATCH + 1 ? { created_at: minute(FOLD_BATCH) } : {}));
    const plan = foldPlan(rows)!;
    expect(plan.fold).toHaveLength(FOLD_BATCH + 2);
    expect(memoryLayers([...rows, { ...summary(0), covers_until: plan.coversUntil }]).recent.every((r) => !plan.fold.includes(r))).toBe(true);
  });

  it("counts only memories newer than the summary", () => {
    expect(foldPlan([summary(10), ...open(FOLD_AT + 10)])).toBeNull();
  });
});

describe("summaryBlock", () => {
  it("is nothing without a summary, or with an empty one", () => {
    expect(summaryBlock(null)).toBe("");
    expect(summaryBlock({ body: "  " })).toBe("");
  });
});
