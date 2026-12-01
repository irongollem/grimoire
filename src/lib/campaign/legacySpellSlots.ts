/**
 * Backups and bundles written before spell slots were derived (#1323) carry `party_members.spell_slots` as a stored list of
 * `{ level, max, used, pool? }`. The database has no such column now: the maxima follow from the class rows, and only what is
 * spent (`spell_slots_used`, by "pool:level") and the slots a character made (`temporary_spell_slots`, by level) are stored. A
 * file that still has the list is translated on the way in, exactly as migration 20261201161001 translated the stored rows: a
 * slot with something spent keeps its count (a slot that names no pool is Spellcasting; a retired "feature" pool is dropped),
 * and a temporary slot keeps its maximum, because nothing else derives that.
 *
 * The maxima in the list are not carried: they are what the class rows now give, which is the point of deriving them.
 */

type Row = Record<string, unknown>;

const SPENT_POOLS = ["spellcasting", "pact", "temporary"] as const;

function isRow(value: unknown): value is Row {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function wholeCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

/**
 * A character row without the stored `spell_slots` list, its spent slots and made slots moved to the columns that hold them. A row
 * that already has the new columns keeps them; one that never had the list is returned as it is.
 */
export function upgradePartyMemberSpellSlots<T extends Row>(member: T): T {
  if (!("spell_slots" in member)) return member;
  const { spell_slots: stored, ...rest } = member;
  // A row written since carries the columns (and, from an export that named the computed field, a derived list that is not state).
  if ("spell_slots_used" in rest || "temporary_spell_slots" in rest) return rest as unknown as T;
  const used: Record<string, number> = {};
  const temporary: Record<string, number> = {};
  for (const entry of Array.isArray(stored) ? stored : []) {
    if (!isRow(entry)) continue;
    const pool = entry.pool === undefined || entry.pool === null ? "spellcasting" : entry.pool;
    if (!SPENT_POOLS.some((known) => known === pool)) continue;
    const level = wholeCount(entry.level);
    if (level < 1 || level > 9) continue;
    const spent = wholeCount(entry.used);
    if (spent > 0) used[`${pool}:${level}`] = spent;
    const made = wholeCount(entry.max);
    if (pool === "temporary" && made > 0) temporary[String(level)] = made;
  }
  return { ...rest, spell_slots_used: used, temporary_spell_slots: temporary } as unknown as T;
}
