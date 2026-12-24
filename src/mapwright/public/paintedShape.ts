/*
 * The stored shape of a painting on a kept map (#1456, M3d). Apart from `painting.ts`, which reads whole recipes,
 * so that both recipe parsers can read it without importing their own reader.
 */
import { isText } from "@/mapwright/public/lockShape";
import { parsePrinted } from "@/mapwright/public/nameKey";

/**
 * A snapshot: what the AI painting on `map_url` was made from and how. `plan` is `planKey` of the recipe at that
 * moment, so it stays as it was while the recipe moves on; that difference is what says the painting is older.
 */
export interface Painted {
  plan: string;
  look: string;
  /**
   * The names the DM had it do without (#1477). They are not in `printed`, which is what the picture letters; Keep
   * needs them to tell this from a drawing that letters other names.
   */
  left?: string[];
}

const MAX_PLAN = 32;

export function parsePainted(raw: unknown): Painted | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const { plan, look, left } = raw as Record<string, unknown>;
  const names = parsePrinted(left);
  return isText(plan) && plan.length <= MAX_PLAN && isText(look) ? { plan, look, ...(names && { left: names }) } : undefined;
}
