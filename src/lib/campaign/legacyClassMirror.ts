/**
 * A backup or bundle written before `party_members.class` and `subclass` left the table carries a character's
 * class twice: in those two columns, and in its `character_classes` rows. Only the rows are restored now. A
 * character that names a class in the column but has no row would come back classless, and a row cannot be made
 * from the name: it has to be pinned to a class definition (the database refuses one without), and picking one by
 * name would put the character in whichever rules the name happens to match. Such a file is refused instead.
 */

type Row = Record<string, unknown>;

/** The names of the characters that carry a legacy `class` but own no class row. */
export function membersLosingTheirClass(members: readonly Row[], classRows: readonly Row[]): string[] {
  const withRows = new Set(classRows.map((row) => row.party_member_id));
  return members
    .filter((member) => typeof member.class === "string" && member.class.trim() !== "" && !withRows.has(member.id))
    .map((member) => (typeof member.name === "string" && member.name !== "" ? member.name : String(member.id)));
}

/** The most levels a character can hold, spent or not. */
const MAX_LEVEL = 20;

/**
 * A backup or bundle written before `party_members.level` was dropped carries a character's level as a column. The
 * level is derived now (the levels spent on its class rows plus `unspent_levels`), so the column is stripped and
 * the part of it no class row accounts for becomes `unspent_levels`: a level 7 character with Fighter 4 comes back
 * holding 3 unspent. A row that carries no `level` (a file written since) is returned as it is. A row that carries
 * both keeps its own `unspent_levels`.
 */
export function withoutDroppedLevel<T extends Row>(member: T, classRows: readonly Row[]): T {
  if (!("level" in member)) return member;
  const { level, ...rest } = member;
  if ("unspent_levels" in rest) return rest as T;
  if (typeof level !== "number" || !Number.isFinite(level)) {
    throw new Error(`Character "${String(member.name ?? member.id)}" has no usable level (${String(level)}) to restore.`);
  }
  const spent = classRows
    .filter((row) => row.party_member_id === member.id)
    .reduce((sum, row) => sum + (typeof row.levels === "number" ? row.levels : 0), 0);
  return { ...rest, unspent_levels: Math.min(MAX_LEVEL, Math.max(0, level - spent)) } as unknown as T;
}
