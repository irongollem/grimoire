// The name culture a place, faction or species pins (`name_culture_id`, #1449) is a campaign roll table's uuid or a
// library table's text id. A backup restore or a world-bundle import has to carry it to the new rows.

import type { IdMap } from "@/lib/campaign/campaignSerialization";

/** Mirrors `content_integrity.sql`: a row of the account's own starts with eight hex digits and a dash; anything else is a library id. */
const USER_ROW_ID = /^[0-9a-f]{8}-/i;

/**
 * The pin on its restored row. A library id is shared and stays. A table the file carries is followed to its restored copy.
 * A uuid the file does not carry is a table of the account's that lives outside the file: a backup keeps it (`keepOutsideRow`,
 * like any other reference it cannot check), a bundle, which carries no roll tables, clears it so the row names no table
 * the importer cannot read.
 */
export function restoredNameCulture(pin: unknown, idMap: IdMap, keepOutsideRow: boolean): string | null {
  if (typeof pin !== "string" || pin === "") return null;
  const restored = idMap.get(pin);
  if (restored) return restored;
  return USER_ROW_ID.test(pin) && !keepOutsideRow ? null : pin;
}
