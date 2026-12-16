/**
 * What the Monster CR card starts from when it is opened from a monster's editor (#1449): the stat block's armor class
 * and average hit points. Damage and attack are NOT read: a stat block holds them as prose and per-entry structures
 * (multiattack steps, options, recharge), and a total guessed from those would be a number the DM did not type. The card
 * leaves them blank for the DM.
 */
import { hitPointsToMax } from "@/lib/dice/dice";

export interface MonsterCrContext {
  hp: number | null;
  ac: number | null;
}

/** The average of a `hit_points` field ("8d8+16", "36 (8d8)", "36"), or null when it holds nothing readable. */
export function averageHitPoints(hitPoints: string | null | undefined): number | null {
  const s = (hitPoints ?? "").trim();
  const leading = /^(\d+)\s*\(/.exec(s);
  if (leading) return Number(leading[1]);
  const avg = hitPointsToMax(s, 0);
  return avg > 0 ? avg : null;
}

export function crStartFields(sb: { armor_class: number; hit_points: string }): MonsterCrContext {
  return { hp: averageHitPoints(sb.hit_points), ac: Number.isFinite(sb.armor_class) && sb.armor_class > 0 ? sb.armor_class : null };
}
