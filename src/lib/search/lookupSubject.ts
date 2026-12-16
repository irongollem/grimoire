/**
 * What the Look up tab of the side dock can read in place (#1437): any record the
 * search finds, or a rule's condition, which has no page of its own.
 */
import { CONDITIONS, getCondition } from "@/rules/conditions";
import { searchRoute, type SearchKind } from "@/lib/search/searchRoute";
import type { RulesetKey } from "@/types/ruleset.types";

export type LookupSubject =
  /** `id` is text: a library record's id is not a uuid. Without a `name` the reader takes it from the loaded record. */
  | { kind: SearchKind; id: string; name?: string; detail?: string | null }
  | { kind: "condition"; name: string; level?: number };

/** The kinds Look up can read in place; any other shows its search line and a way to its page. */
export const LOOKUP_READER_KINDS = ["spell", "monster", "item", "npc", "party_member", "roll_table"] as const satisfies readonly SearchKind[];
export type LookupReaderKind = (typeof LOOKUP_READER_KINDS)[number];

/** What a subject is called on screen when its record says no more. */
export const LOOKUP_KIND_LABELS: Record<SearchKind | "condition", string> = {
  npc: "NPC",
  party_member: "Party member",
  monster: "Monster",
  note: "Note",
  spell: "Spell",
  item: "Item",
  location: "Place",
  faction: "Faction",
  deity: "Deity",
  quest: "Quest",
  canon: "Canon",
  roll_table: "Roll table",
  condition: "Condition",
};

/** The page a subject opens on; null for a condition, which has none. */
export function lookupPageRoute(subject: LookupSubject): string | null {
  return subject.kind === "condition" ? null : searchRoute(subject.kind, subject.id);
}

/** The conditions a search term names, those starting with it first. An empty term names none. */
export function matchConditions(q: string, ruleset: RulesetKey): LookupSubject[] {
  const term = q.trim().toLowerCase();
  if (!term) return [];
  const rank = (name: string) => (name.toLowerCase().startsWith(term) ? 0 : 1);
  return CONDITIONS.filter((name) => name.toLowerCase().includes(term) && getCondition(name, ruleset))
    .sort((a, b) => rank(a) - rank(b))
    .map((name) => ({ kind: "condition", name }));
}
