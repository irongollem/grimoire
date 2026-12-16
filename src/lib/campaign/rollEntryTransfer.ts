// What a roll table's entries name by id (#1449): tables inside a label, a prepared encounter and a creature,
// item or NPC. Backup restore and copy-to-campaign both have to carry these to the new ids.

import { itemRefOn, splitItemRef } from "@/lib/itemRef";
import { labelSegments, tableToken } from "@/lib/rollTables/refs";
import { remapKeep, type IdMap } from "@/lib/campaign/campaignSerialization";

/** The label with every `{{table:<id>}}` token replaced by what `replace` answers for its id. */
export function mapTableTokens(label: string, replace: (id: string) => string): string {
  return labelSegments(label)
    .map((s) => (s.kind === "text" ? s.text : replace(s.id)))
    .join("");
}

/** A restored table's entries, pointing at the restored rows. An id the backup did not carry stays as it is. */
export function restoredRollEntries(entries: unknown, idMap: IdMap): unknown {
  if (!Array.isArray(entries)) return entries;
  return entries.map((entry: unknown) => {
    if (!entry || typeof entry !== "object") return entry;
    const next: Record<string, unknown> = { ...(entry as Record<string, unknown>) };
    if (typeof next.label === "string") next.label = mapTableTokens(next.label, (id) => tableToken(idMap.get(id) ?? id));
    if (next.encounter_id) next.encounter_id = remapKeep(next.encounter_id, idMap);
    const ref = next.ref as { kind: string; id: string } | null | undefined;
    if (ref) {
      // An item on a base is one string, `entry@base`: the entry is what the restore gave a new id.
      const { entryId, baseId } = splitItemRef(ref.id);
      next.ref = { ...ref, id: itemRefOn(idMap.get(entryId) ?? entryId, baseId) };
    }
    return next;
  });
}
