import type { UsesCost } from "./mechanics.types.ts";
import { restOf, type ResourcePool, type ResourcesUsed } from "./characterFeatures.ts";

/**
 * Spending and restoring a feature's uses (#976). Pure: the sheet, the Actions
 * list and the encounter runner all write through these, so "Cutting Words
 * needs a Bardic Inspiration left" is decided in one place.
 *
 * An unlimited pool (2014 Rage at 20) is never stored, so a cost against it is
 * always payable and changes nothing. A cost against a pool the character does
 * not have is never payable: a feature that spends Ki is unusable without Ki,
 * not free.
 */

export type Remaining = number | "unlimited" | null;

/** What is left of a pool: a number, "unlimited", or null when the character has no such pool. */
export function remainingUses(used: ResourcesUsed, pools: readonly ResourcePool[], key: string): Remaining {
  const pool = pools.find(p => p.key === key);
  if (!pool) return null;
  if (pool.max === "unlimited") return "unlimited";
  const entry = Object.hasOwn(used, key) ? used[key] : undefined;
  // A max lowered below what was spent (a level undone) leaves nothing, never a negative count.
  return entry ? Math.max(0, pool.max - entry.used) : pool.max;
}

export function canPay(used: ResourcesUsed, pools: readonly ResourcePool[], cost: UsesCost): boolean {
  const left = remainingUses(used, pools, cost.key);
  if (left === null) return false;
  return left === "unlimited" || left >= cost.amount;
}

/**
 * Why a cost that cannot be paid cannot be, in the words the sheet shows (call it only once `canPay` said no).
 * A pool the character does not hold is "not available", never "none left":
 * "left" says a pool exists and is spent, and a missing pool (a feature map that
 * names no Channel Divinity, say) is a different fault the player must not read
 * as having used it up.
 */
export function unpayableReason(left: Remaining, label: string): string {
  return left === null ? `${label} not available` : `No ${label} left`;
}

/** What is spent after paying `cost`. Throws when it cannot be paid, so a caller cannot spend past the max. */
export function payCost(used: ResourcesUsed, pools: readonly ResourcePool[], cost: UsesCost): ResourcesUsed {
  if (!canPay(used, pools, cost)) {
    throw new Error(`Not enough ${pools.find(p => p.key === cost.key)?.label ?? cost.key} left`);
  }
  const pool = pools.find(p => p.key === cost.key);
  if (!pool || pool.max === "unlimited") return used;
  const entry = Object.hasOwn(used, cost.key) ? used[cost.key] : undefined;
  return {
    ...used,
    [cost.key]: {
      used: (entry ? entry.used : 0) + cost.amount,
      rest: entry ? entry.rest : restOf(pool.recharge),
      ...(pool.shortRestRegain !== null ? { short_rest_regain: pool.shortRestRegain } : {}),
    },
  };
}

/** Gives back `amount` uses, never below none spent; the entry goes when nothing is spent. A pool the character lacks is left alone. */
export function restoreUses(used: ResourcesUsed, pools: readonly ResourcePool[], key: string, amount: number): ResourcesUsed {
  const pool = pools.find(p => p.key === key);
  const entry = Object.hasOwn(used, key) ? used[key] : undefined;
  if (!pool || pool.max === "unlimited" || !entry) return used;
  const left = entry.used - amount;
  if (left <= 0) {
    return Object.fromEntries(Object.entries(used).filter(([k]) => k !== key));
  }
  return { ...used, [key]: { ...entry, used: left } };
}

/** The class choices with a toggle switched. The rest RPC switches every `<key>_active` off. */
export function withToggle<T extends Record<string, unknown>>(classChoices: T, key: string, on: boolean): T & Record<string, boolean> {
  return { ...classChoices, [`${key}_active`]: on };
}
