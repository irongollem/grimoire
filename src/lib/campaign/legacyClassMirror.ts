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
