import { supabase } from "@/lib/supabase";

/** A row of a backup or bundle, or one ready to insert. */
type Row = Record<string, unknown>;

const keyOf = (r: Row): string => `${String(r.party_member_id)}|${String(r.spell_id)}|${String(r.source_type)}`;

/**
 * The spells of a file that still have to be inserted, once its characters exist (#911 wave 10). The database gives a
 * character the spells its traits bring the moment the character is written, so the file's copy of one (or an older
 * file's, which does not say where it came from) is not inserted a second time; how many of its uses were left is put
 * back on the row the database made. A spell whose trait did not come over is kept as the character's own. `rows` carry
 * the new ids. Every row leaves without `granted_by_feature`: only the server writes it.
 */
export async function settleTraitSpells(rows: readonly Row[]): Promise<Row[]> {
  const members = [...new Set(rows.map((r) => r.party_member_id).filter((id): id is string => typeof id === "string"))];
  if (members.length === 0) return [];
  const { data, error } = await supabase
    .from("character_spells")
    .select("id, party_member_id, spell_id, source_type, uses_per_day, uses_remaining, granted_by_feature")
    .in("party_member_id", members);
  if (error) throw error;
  const given = new Map((data ?? []).filter((r) => r.granted_by_feature !== null).map((r) => [keyOf(r), r]));
  const left: Row[] = [];
  for (const { granted_by_feature: _given, ...row } of rows) {
    const made = given.get(keyOf(row));
    if (made === undefined) {
      left.push(row);
      continue;
    }
    const remaining = row.uses_remaining;
    if (typeof remaining !== "number" || made.uses_per_day === null || remaining === made.uses_remaining || remaining > made.uses_per_day) continue;
    const { error: usesError } = await supabase.from("character_spells").update({ uses_remaining: remaining }).eq("id", made.id);
    if (usesError) throw usesError;
  }
  return left;
}
