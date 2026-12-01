import type { CharacterClass } from "@/types/multiclass.types";

/** One class row's hit dice: `total` is its levels, `left` what has not been spent, `die` the size (null while its definition has not loaded). */
export interface HitDicePool {
  rowId: string;
  className: string;
  die: number | null;
  total: number;
  left: number;
}

export interface HitDicePools {
  pools: HitDicePool[];
  /** Every row's levels: the hit dice the character has. */
  total: number;
  /** Every row's dice left. */
  left: number;
}

type PoolRow = Pick<CharacterClass, "id" | "class_name" | "levels" | "hit_dice_used" | "class_definition_id" | "class_definition_kind">;

/**
 * The hit dice a character has, per class row: one die per level spent on the row, less `hit_dice_used`. Never below none left,
 * so a count spent before a level was taken back reads 0 rather than a negative. The die comes from the row's own definition
 * (`hitDieOf`), which is null until it loads.
 */
export function hitDicePools(rows: readonly PoolRow[], hitDieOf: (row: PoolRow) => number | null): HitDicePools {
  const pools = rows.map((row): HitDicePool => ({
    rowId: row.id,
    className: row.class_name,
    die: hitDieOf(row),
    total: row.levels,
    left: Math.max(0, row.levels - row.hit_dice_used),
  }));
  return {
    pools,
    total: pools.reduce((sum, pool) => sum + pool.total, 0),
    left: pools.reduce((sum, pool) => sum + pool.left, 0),
  };
}

/**
 * How many spent hit dice a long rest gives back, by the character's own edition: 2024 all of them (PHB 2024 "Long Rest"), 2014
 * half the character's total, at least one, and never more than were spent (PHB 2014 "Long Rest"). The database does the giving
 * (`take_spellcasting_rest`); this is the dialog's sentence.
 */
export function longRestHitDice(ruleset: "2014" | "2024", hitDice: Pick<HitDicePools, "total" | "left">): number {
  const spent = hitDice.total - hitDice.left;
  if (ruleset === "2024") return spent;
  return Math.min(spent, Math.max(1, Math.floor(hitDice.total / 2)));
}
