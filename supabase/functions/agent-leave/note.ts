// The body of the note a sitting leaves behind: a TipTap document, as the editor stores it (a JSON string).
// The summary of the sitting first (what the next sitting reads through `previously()`, so it must lead), then, when
// the narrator filed facts the party knows, one line saying what they are and the facts as a bulleted list, in the
// order they were filed.

export function noteDocument(summary: string | null, facts: string[]): string {
  const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
  const content: object[] = [];
  if (summary !== null) {
    // The summariser answers plain prose; a blank line is a new paragraph.
    for (const part of summary.split(/\n\s*\n/)) {
      const text = part.trim();
      if (text !== "") content.push(paragraph(text));
    }
  }
  if (facts.length > 0) {
    content.push(paragraph("What went on the record at the AI table."));
    content.push({ type: "bulletList", content: facts.map((fact) => ({ type: "listItem", content: [paragraph(fact)] })) });
  }
  return JSON.stringify({ type: "doc", content });
}
