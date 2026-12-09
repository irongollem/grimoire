/**
 * The words on a Scriptorium list card (#1115): what it is, and one line that
 * says how it stands. A handout says its paper and who holds it ("Letter · with
 * Pip and Wren", "Notice · not given yet"); a book says its size.
 */
import { describeHandoutHolders } from "@/scriptorium/lib/handoutShareSummary";
import { scriptoriumLook } from "@/scriptorium/public/lib/looks";
import type { ScriptoriumDocumentSummary, ScriptoriumKind } from "@/scriptorium/public/types";

export const KIND_LABELS: Record<ScriptoriumKind, string> = { handout: "Handout", book: "Book" };

type CardDoc = Pick<
  ScriptoriumDocumentSummary,
  "kind" | "theme" | "audience" | "audience_members" | "word_count" | "scriptorium_chapters"
>;

/** "with Pip and Wren", "with the whole party", "not given yet". Holders the active party cannot name are counted ("2 of 3", or "2 players" before the party loads). */
function audience(doc: CardDoc, partyNames: ReadonlyMap<string, string>): string {
  if (doc.audience === "nobody") return "not given yet";
  const party = [...partyNames].map(([id, name]) => ({ id, name }));
  return `with ${describeHandoutHolders(doc, party)}`;
}

export function documentMeta(doc: CardDoc, partyNames: ReadonlyMap<string, string>): string {
  if (doc.kind === "handout") return `${scriptoriumLook(doc.theme).label} · ${audience(doc, partyNames)}`;
  const chapters = doc.scriptorium_chapters[0].count;
  return `${chapters} ${chapters === 1 ? "chapter" : "chapters"} · ${doc.word_count.toLocaleString("en-US")} words`;
}
