import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { isUsageName, USAGE_ACTIONS } from "./usageEvents";

describe("usage names", () => {
  it("keeps the action list equal to the one the server enforces", () => {
    const sql = readFileSync(
      resolve(__dirname, "../../../supabase/migrations/20261215145538_usage_counters.sql"),
      "utf8",
    );
    // The check constraint: kind = 'action' and name in ( ... )
    const block = /kind = 'action' and name in \(([^)]*)\)/.exec(sql);
    expect(block).not.toBeNull();
    const inSql = [...(block?.[1] ?? "").matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect([...inSql].sort()).toEqual([...USAGE_ACTIONS].sort());
  });

  it.each([
    ["action", "fight_start", true],
    ["action", "not_an_action", false],
    ["action", "dashboard", false], // a route name is not an action
    ["route", "dashboard", true],
    ["route", "fight_start", false], // underscore is not a route character
    ["route", "Dashboard", false],
    ["route", "1abc", false],
    ["route", "a".repeat(48), true],
    ["route", "a".repeat(49), false],
    ["rage_click", "npc-detail", true],
    ["dead_click", "", false],
    ["bogus", "dashboard", false],
  ])("isUsageName(%s, %s) is %s", (kind, name, ok) => {
    expect(isUsageName(kind, name)).toBe(ok);
  });
});
