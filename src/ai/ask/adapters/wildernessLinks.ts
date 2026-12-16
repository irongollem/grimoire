/**
 * The wilderness roll's creature links (#1449 round 4b): a table entry names its creature by one library row id
 * (`srd_srd_2024_wolf`), but a campaign sees only the rows of its own ruleset and enabled books, so the id alone finds
 * nothing for a 2014 campaign. The creature is the same one under `library_monsters.conceptual_key` ("wolf"), so a link
 * resolves by data, never by name: the exact id when it is visible, else the visible row with the link's key,
 * the campaign ruleset's own SRD book first, then any enabled book.
 */
import { supabase } from "@/lib/supabase";
import type { MonsterIndexEntry } from "@/types/monster.types";
import type { RulesetKey } from "@/types/ruleset.types";
import type { EntryRef } from "@/types/tableQuestion.types";
import type { VisibleMonster } from "@/ai/ask/adapters/wildernessRoll";

/** The ids of the creatures a table's entries link. */
export function linkedMonsterIds(entries: readonly object[]): string[] {
  const ids = new Set<string>();
  for (const entry of entries) {
    const ref: unknown = "ref" in entry ? entry.ref : null;
    if (typeof ref === "object" && ref !== null && "kind" in ref && ref.kind === "monster" && "id" in ref && typeof ref.id === "string") ids.add(ref.id);
  }
  return [...ids];
}

/** The creature key of each linked row id. One read, only for the ids asked; an error is thrown, never read as "no key". */
export async function fetchConceptualKeys(ids: readonly string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await supabase.from("library_monsters").select("id, conceptual_key").in("id", [...ids]);
  if (error) throw error;
  const keys = new Map<string, string>();
  for (const row of data ?? []) if (row.conceptual_key) keys.set(row.id, row.conceptual_key);
  return keys;
}

/** The visible Bestiary row a link names: its own id, else the visible row of the same creature (see the file's head). */
export function resolveLinkedMonster(
  ref: EntryRef,
  visible: readonly Pick<MonsterIndexEntry, "id" | "name" | "source" | "conceptual_key">[],
  keyById: ReadonlyMap<string, string>,
  ruleset: RulesetKey,
): VisibleMonster | null {
  const exact = visible.find((m) => m.id === ref.id);
  if (exact !== undefined) return { id: exact.id, name: exact.name };
  const key = keyById.get(ref.id);
  if (key === undefined) return null;
  const same = visible.filter((m) => m.conceptual_key === key);
  const found = same.find((m) => m.source === `srd-${ruleset}`) ?? same[0];
  return found === undefined ? null : { id: found.id, name: found.name };
}
