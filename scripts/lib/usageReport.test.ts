import { describe, expect, it } from "vitest";
import { buildReport, FLOOR, type CounterRow } from "./usageReport";

const row = (kind: CounterRow["kind"], name: string, lens: CounterRow["lens"], n: number): CounterRow => ({
  week: "2026-12-07",
  kind,
  name,
  lens,
  n,
});

describe("buildReport", () => {
  it("sums dm and player across weeks and orders by total", () => {
    const r = buildReport([
      row("route", "npcs", "dm", 10),
      { ...row("route", "npcs", "dm", 4), week: "2026-12-14" },
      row("route", "npcs", "player", 3),
      row("route", "atlas", "dm", 20),
    ]);
    expect(r.routes.map((l) => [l.name, l.dm, l.player])).toEqual([
      ["atlas", 20, 0],
      ["npcs", 14, 3],
    ]);
  });

  it("hides a cell under the floor, so a screen one person opened never appears", () => {
    expect(FLOOR).toBe(5);
    const r = buildReport([row("route", "rare", "dm", FLOOR - 1), row("action", "damage", "dm", FLOOR)]);
    expect(r.routes).toEqual([]);
    expect(r.actions.map((l) => l.name)).toEqual(["damage"]);
  });

  it("reports rage and dead clicks per 1,000 views of the same route", () => {
    const r = buildReport([row("route", "fights", "dm", 200), row("rage_click", "fights", "dm", 10), row("dead_click", "fights", "dm", 20)]);
    expect(r.frustration).toEqual([{ name: "fights", views: 200, rage: 10, dead: 20, ragePer1000: 50, deadPer1000: 100 }]);
  });

  it("leaves out a route whose signals are under the floor", () => {
    const r = buildReport([row("route", "fights", "dm", 200), row("rage_click", "fights", "dm", 2)]);
    expect(r.frustration).toEqual([]);
  });
});
