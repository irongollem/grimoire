interface Node {
  type: string;
  text?: string;
  content?: Node[];
}

const paragraph = (text: string): Node => ({ type: "paragraph", content: [{ type: "text", text }] });

/** A stored rich text as a document: Tiptap JSON as it is, older plain text as a paragraph per line. */
function documentOf(value: string | null | undefined): Node[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed === "object" && parsed !== null && "type" in parsed) return (parsed as Node).content ?? [];
  } catch {
    // Not JSON: plain text.
  }
  return value.split(/\n+/).filter((line) => line.trim() !== "").map(paragraph);
}

/** The stored rich text with `text` added as a new last paragraph. Nothing already written is replaced. */
export function appendParagraph(value: string | null | undefined, text: string): string {
  const content = documentOf(value);
  // An editor that was typed in and cleared keeps one empty paragraph: the new one takes its place.
  const last = content.at(-1);
  const kept = last?.type === "paragraph" && !last.content?.length ? content.slice(0, -1) : content;
  return JSON.stringify({ type: "doc", content: [...kept, paragraph(text)] });
}
