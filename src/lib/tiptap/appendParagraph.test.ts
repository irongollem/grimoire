import { describe, expect, it } from "vitest";
import { appendParagraph } from "./appendParagraph";

const doc = (...content: unknown[]) => JSON.stringify({ type: "doc", content });
const p = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });

describe("appendParagraph", () => {
  // Bug caught: the backstory already written replaced by the rolled hook.
  it("adds a last paragraph and keeps everything before it", () => {
    const list = { type: "bulletList", content: [{ type: "listItem", content: [p("a debt")] }] };
    expect(appendParagraph(doc(p("Born at sea."), list), "A hook")).toBe(doc(p("Born at sea."), list, p("A hook")));
  });

  // Bug caught: notes kept as plain text from before rich text thrown away.
  it("keeps older plain text, line by line", () => {
    expect(appendParagraph("Born at sea.\n\nOwes a ferryman.", "A hook")).toBe(doc(p("Born at sea."), p("Owes a ferryman."), p("A hook")));
  });

  // Bug caught: an untouched or cleared editor leaving a blank line above the hook.
  it.each(["", doc({ type: "paragraph" })])("starts an empty field with the hook alone", (empty) => {
    expect(appendParagraph(empty, "A hook")).toBe(doc(p("A hook")));
  });
});
