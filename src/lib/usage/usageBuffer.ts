/**
 * In-memory tally of anonymous usage counters (#1437 d1). Nothing is persisted:
 * a closed tab loses what it had not flushed. Statically reachable from boot, so
 * it imports nothing heavy; the flush lives in `usageFlush.ts`.
 */
import { isUsageName, type UsageItem, type UsageKind, type UsageLens } from "./usageEvents";

/** Most distinct cells held at once; a runaway caller cannot grow the map. */
export const MAX_USAGE_CELLS = 200;

interface UsageContext {
  send: boolean;
  lens: UsageLens;
}

let context: (() => UsageContext) | null = null;
const cells = new Map<string, number>();

const SEP = "|";

export function configureUsage(ctx: () => UsageContext): void {
  context = ctx;
}

function add(key: string, n: number): void {
  const held = cells.get(key);
  if (held !== undefined) {
    cells.set(key, held + n);
    return;
  }
  if (cells.size >= MAX_USAGE_CELLS) return;
  cells.set(key, n);
}

export function count(kind: UsageKind, name: string): void {
  try {
    if (!context) return;
    const { send, lens } = context();
    if (!send) return;
    if (!isUsageName(kind, name)) return;
    add([kind, name, lens].join(SEP), 1);
  } catch {
    // Counting must never break the app.
  }
}

/** Whether counting is on for this account right now: the same `send` gate `count` obeys. */
export function usageAllowed(): boolean {
  try {
    return context !== null && context().send;
  } catch {
    return false;
  }
}

/** Throws away what is held (a different account is about to count into it). */
export function discardUsage(): void {
  cells.clear();
}

export function pendingUsage(): number {
  return cells.size;
}

export function drain(): UsageItem[] {
  const items: UsageItem[] = [];
  for (const [key, n] of cells) {
    const [kind, name, lens] = key.split(SEP) as [UsageKind, string, UsageLens];
    items.push({ kind, name, lens, n });
  }
  cells.clear();
  return items;
}

export function restore(items: UsageItem[]): void {
  for (const { kind, name, lens, n } of items) add([kind, name, lens].join(SEP), n);
}

export function resetUsageBuffer(): void {
  cells.clear();
  context = null;
}
