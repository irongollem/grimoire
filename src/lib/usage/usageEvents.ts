/**
 * The vocabulary of anonymous usage counters (#1437 d1). Mirrors the check
 * constraint and `record_usage` in `20261215145538_usage_counters.sql`; the
 * test of this file reads that migration and holds the two lists equal.
 */
export const USAGE_ACTIONS = [
  "fight_setup",
  "fight_start",
  "fight_end",
  "fight_abandon",
  "turn_taken",
  "damage",
  "heal",
  "sheet_damage",
  "sheet_heal",
  "rest_short",
  "rest_long",
  "search_pick",
  "search_command",
  "quick_create",
] as const;

export type UsageAction = (typeof USAGE_ACTIONS)[number];

export const USAGE_KINDS = ["route", "action", "rage_click", "dead_click"] as const;
export type UsageKind = (typeof USAGE_KINDS)[number];

export type UsageLens = "dm" | "player";

// A type alias, not an interface: an interface has no index signature and so is not assignable to the RPC's `Json`.
export type UsageItem = {
  kind: UsageKind;
  name: string;
  lens: UsageLens;
  n: number;
};

/** A route name, as the server accepts it for every kind but `action`. */
export const ROUTE_NAME_RE = /^[a-z][a-z0-9-]{0,47}$/;

export function isUsageName(kind: string, name: string): boolean {
  if (!(USAGE_KINDS as readonly string[]).includes(kind)) return false;
  if (kind === "action") return (USAGE_ACTIONS as readonly string[]).includes(name);
  return ROUTE_NAME_RE.test(name);
}
