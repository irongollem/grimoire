/*
 * The stored shape of a painting on a kept map (#1456, M3d). Apart from `painting.ts`, which reads whole recipes,
 * so that both recipe parsers can read it without importing their own reader.
 */
import { isText } from "@/mapwright/public/lockShape";

/**
 * A snapshot: what the AI painting on `map_url` was made from and how. `plan` is `planKey` of the recipe at that
 * moment, so it stays as it was while the recipe moves on; that difference is what says the painting is older.
 */
export interface Painted {
  plan: string;
  look: string;
}

const MAX_PLAN = 32;

export function parsePainted(raw: unknown): Painted | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const { plan, look } = raw as Record<string, unknown>;
  return isText(plan) && plan.length <= MAX_PLAN && isText(look) ? { plan, look } : undefined;
}
