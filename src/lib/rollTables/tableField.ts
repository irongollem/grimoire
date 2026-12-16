/**
 * The DOM side of a table inside an entry (#1449): the editor shows each
 * `{{table:<id>}}` token as an "@Name" chip in a contenteditable, and these turn
 * the one into the other. Browser only; the edge functions share the rest of
 * this folder and never import this file.
 */

import { tableToken } from "@/lib/rollTables/refs";

/** What a label field needs to know about the tables around it. */
export interface TableRefContext {
  /** The tables "@" offers. `book` names a library table's book. */
  options: readonly { id: string; name: string; book: string | null }[];
  nameOf: (id: string) => string | null;
  /** The table being edited; empty while it is not saved yet. */
  selfId: string;
}

/** Longest "@..." still read as a table being looked up (names have spaces). */
const MAX_QUERY = 40;

/** Lets the caret sit before or after a chip that opens or closes the field. */
export const CARET_HOLD = "​";

export function chipText(name: string | null): string {
  return name === null ? "@missing table" : `@${name}`;
}

export function chipClass(self: boolean): string {
  const tone = self
    ? "border-tone-danger/40 bg-tone-danger/10 text-destructive"
    : "border-primary/50 bg-primary/10 text-primary";
  return `inline-block rounded-full border px-2 text-caption font-semibold ${tone}`;
}

/** The token string a field's content stands for. */
export function serialiseField(root: Node): string {
  let out = "";
  for (const node of root.childNodes) {
    if (node instanceof Text) {
      out += node.data.replaceAll(CARET_HOLD, "").replace(/ /g, " ").replace(/[\r\n]+/g, " ");
    } else if (node instanceof Element) {
      const id = node.getAttribute("data-table-id");
      out += id ? tableToken(id) : serialiseField(node);
    }
  }
  return out;
}

/** The "@..." being typed at the end of `before`, the text up to the caret. */
export function mentionAt(before: string): { query: string; start: number } | null {
  const start = before.lastIndexOf("@");
  if (start < 0) return null;
  // "rope@10gp" is not a lookup.
  if (start > 0 && !/[\s ​(]/.test(before[start - 1])) return null;
  const query = before.slice(start + 1).replace(/ /g, " ");
  if (query.length > MAX_QUERY || query.startsWith(" ")) return null;
  return { query, start };
}
