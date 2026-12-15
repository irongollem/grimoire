/**
 * The prose of an attack entry that its summary line does not already say (#1437).
 * "Melee Weapon Attack: +5 to hit, reach 5 ft., one creature. Hit: 5 (1d4 + 3) piercing damage. The target
 * is grappled." has a structure that reads out as "+5 to hit, reach 5 ft. 5 (1d4 + 3) piercing", so the
 * stat block shows that line and only what comes after the damage, one sentence a line.
 */
import type { StatBlockEntry } from "../../types/statBlock.types.ts";
import { SENTENCE_BREAK } from "./damageParts.ts";
import { attackLineEnd } from "./parseAction.ts";
import { entryMatchText } from "./proseText.ts";

/**
 * The sentences after the attack line's damage; an empty list when nothing follows it. Null when the entry
 * is not an attack the parser reads from the start of its text: the caller then keeps the whole description.
 * Bold and italics do not survive, the lines are plain text.
 */
export function attackRiderLines(entry: Pick<StatBlockEntry, "description" | "structured">): string[] | null {
  const { structured } = entry;
  if (structured.kind !== "attack" || !structured.attack) return null;
  const text = entryMatchText(entry.description);
  const end = attackLineEnd(text);
  if (end === null) return null;
  const rest = text.slice(end).replace(/^\s*damage\b/i, "").replace(/^[\s.,;:]+/, "");
  const lines: string[] = [];
  let from = 0;
  for (const m of rest.matchAll(new RegExp(SENTENCE_BREAK.source, "g"))) {
    lines.push(rest.slice(from, m.index + 1));
    from = m.index + m[0].length;
  }
  lines.push(rest.slice(from));
  return lines.map((l) => l.trim()).filter((l) => l.length > 0);
}
