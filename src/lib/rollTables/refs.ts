/**
 * A table inside an entry (#1449): a `{{table:<id>}}` token in the entry's label,
 * rolled when the entry comes up. Pure, and shared with the edge functions, so
 * relative imports only.
 */

export type LabelSegment = { kind: "text"; text: string } | { kind: "table"; id: string };

const TOKEN = /\{\{table:([A-Za-z0-9_-]+)\}\}/g;

export function tableToken(id: string): string {
  return `{{table:${id}}}`;
}

export function labelSegments(label: string): LabelSegment[] {
  const segments: LabelSegment[] = [];
  let at = 0;
  for (const match of label.matchAll(TOKEN)) {
    if (match.index > at) segments.push({ kind: "text", text: label.slice(at, match.index) });
    segments.push({ kind: "table", id: match[1] });
    at = match.index + match[0].length;
  }
  if (at < label.length) segments.push({ kind: "text", text: label.slice(at) });
  return segments;
}

/** The ids a label rolls on, in the order written. */
export function tableRefsOf(label: string): string[] {
  return labelSegments(label).flatMap((s) => (s.kind === "table" ? [s.id] : []));
}

/** Whether rolling these entries can need another table, so a caller knows to load them. */
export function referencesTables(entries: readonly { label: string }[]): boolean {
  return entries.some((e) => tableRefsOf(e.label).length > 0);
}

/** The label as it reads before a roll: each token as the table's `@Name`. */
export function plainLabel(label: string, nameOf: (id: string) => string | null): string {
  return labelSegments(label)
    .map((s) => {
      if (s.kind === "text") return s.text;
      const name = nameOf(s.id);
      return name === null ? "@missing table" : `@${name}`;
    })
    .join("");
}
