import { rollTable, type RollableEntry, type TableResolver, type TraceRoll } from "@/lib/rollTables/engine";
import { labelSegments, referencesTables } from "@/lib/rollTables/refs";
import { questionShape, rolledAsWeights } from "@/lib/rollTables/weights";
import type { EntryRef, TableQuestion, TableQuestionOption } from "@/types/tableQuestion.types";
import type { RollTable, RollTableEntry } from "@/types/rollTable.types";

/** The key a picture is looked up by: kind and id, since a monster and an item may share an id. */
export function entryRefKey(ref: EntryRef): string {
  return `${ref.kind}:${ref.id}`;
}

export interface EntryPicture {
  name: string;
  image_url: string | null;
  focal: { x: number; y: number } | null;
}

/**
 * The snapshot a question carries: one option per entry, in entry order. Players
 * read this instead of the DM-only roll table, so nothing private goes in: DM
 * notes are never copied, and an NPC ref only goes into a gift, where the NPC
 * joins the party (elsewhere its id has no use to a player, and a disguised
 * NPC's would say more than its picture). An entry with a blank label is
 * skipped, the database refuses one.
 */
export function buildQuestionOptions(
  entries: readonly RollTableEntry[],
  pictures: ReadonlyMap<string, EntryPicture>,
  { gift }: { gift: boolean },
): TableQuestionOption[] {
  const options: TableQuestionOption[] = [];
  for (const entry of entries) {
    const label = entry.label.trim();
    if (!label) continue;
    const picture = entry.ref ? pictures.get(entryRefKey(entry.ref)) : undefined;
    const blurb = entry.blurb?.trim();
    options.push({
      id: entry.id,
      label,
      blurb: blurb ? blurb : null,
      image_url: picture?.image_url ?? null,
      focal: picture?.focal ?? null,
      ref: entry.ref && (gift || entry.ref.kind !== "npc") ? { kind: entry.ref.kind, id: entry.ref.id } : null,
      min: entry.min,
      max: entry.max,
    });
  }
  return options;
}

/**
 * What a nested roll says to a player. A roll that came to nothing (a missing, self or too-deep table, or a face
 * no entry covers) says nothing: the engine's text for those is a table's name or a DM's marker.
 */
function playerText(node: TraceRoll<RollableEntry>): string {
  if (node.problem || !node.entry) return "";
  const rolledTwice = node.entry.roll_twice && node.children.length > 0 && node.children.every((c) => c.tableId === node.tableId && !c.problem);
  if (rolledTwice) return node.children.map(playerText).filter(Boolean).join("; ");
  let next = 0;
  const text = labelSegments(node.entry.label)
    .map((segment) => (segment.kind === "text" ? segment.text : playerText(node.children[next++])))
    .join("");
  return text
    .replace(/\(\s*\)|\[\s*\]/g, "")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * The die and entries a send snapshots (#1449): a weighted table as cumulative ranges, "roll twice" entries left
 * out, and every table named inside an entry rolled now, once, so players read results and never a token or a
 * table's name. The same seed reads the same, so the dialog's preview is what gets sent.
 */
export function questionEntries(
  table: Pick<RollTable, "id" | "name" | "dice" | "entries">,
  { seed, resolve }: { seed: number; resolve: TableResolver<RollableEntry> },
): { dice: TableQuestion["dice"]; entries: RollTableEntry[] } {
  const written = table.entries.map((entry, i) => {
    if (entry.roll_twice || !referencesTables([entry])) return entry;
    // Rolled as a table of this entry alone, under this table's id, so a table naming itself is refused.
    const alone = { id: table.id, name: table.name, dice: null, entries: [{ ...entry, weight: 1 }] };
    const rolled = rollTable<RollableEntry>(alone, { seed: (seed + i) >>> 0, resolve });
    return { ...entry, label: playerText(rolled.root) };
  });
  // A line with no words is no option. A die table that loses one is laid again over what is left, as one that
  // loses a "roll twice" entry is: kept as written, its faces would have a gap nobody can read.
  const worded = written.filter((e) => e.roll_twice || e.label.trim());
  const relay = table.dice !== null && worded.length < written.length;
  const shape = questionShape(relay ? { dice: null, entries: rolledAsWeights(worded) } : { dice: table.dice, entries: worded });
  // `questionShape` answers `1d<n>` or null.
  return { dice: shape.dice as TableQuestion["dice"], entries: shape.entries };
}
