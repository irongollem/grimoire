/**
 * Backups written before #911 wave 7 carry tracker values with a `rule_key` (the key of a built-in rule with a tracker, of
 * which there has never been one). The column is gone: a value belongs to a custom rule, by `rule_id`. A file's row loses the
 * column on the way in; a row with no `rule_id` has nothing to belong to and is left out, as the migration deleted such rows.
 *
 * The rules themselves (`rules`, with their levels' effects) are in a backup only since after that migration, which translated the
 * stored ones, so there are no old-shape effects to translate here. No bundle carries them.
 */
type Row = Record<string, unknown>;

export function upgradeTrackerStateRows<T extends Row>(rows: readonly T[]): Omit<T, "rule_key">[] {
  return rows.flatMap((row) => {
    if (typeof row.rule_id !== "string") return [];
    const { rule_key: _retired, ...rest } = row;
    return [rest];
  });
}
