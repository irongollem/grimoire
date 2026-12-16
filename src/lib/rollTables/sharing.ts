/**
 * A shared table (`roll_tables.players_can_roll`) may name other tables of the DM's in its entries. Players roll only
 * what is shared: `get_player_roll_tables` puts "(ask your DM)" where an unshared one is named, so the editor names them
 * here before a player finds out. A library table is readable by every account and never listed.
 */
import { tableRefsOf } from "@/lib/rollTables/refs";

export function unsharedTableNames(
  entries: readonly { label: string }[],
  own: readonly { id: string; name: string; players_can_roll: boolean }[],
  selfId: string | null,
): string[] {
  const referenced = new Set(entries.flatMap((e) => tableRefsOf(e.label)));
  return own.filter((t) => t.id !== selfId && !t.players_can_roll && referenced.has(t.id)).map((t) => t.name);
}
