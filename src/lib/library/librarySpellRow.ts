import type { Tables } from "../../types/database.generated.ts";
import type { Spell } from "../../types/spell.types.ts";

/** A `library_spells` row as a `Spell`: it belongs to no user, and when an admin last looked at its picture is the admin queue's. */
export function librarySpellRow({ focal_point_checked_at: _checked, ...row }: Tables<"library_spells">): Spell {
  return { ...row, user_id: "" } as Spell;
}
