// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import type { Editor } from "@tiptap/core";
import { pictureNodeAt } from "./pictureAtTarget";

function fake(nodes: { name: string; pos: number }[]) {
  const root = document.createElement("div");
  const doms = new Map<number, HTMLElement>();
  for (const n of nodes) {
    const wrap = document.createElement("div");
    wrap.appendChild(document.createElement("img"));
    root.appendChild(wrap);
    doms.set(n.pos, wrap);
  }
  const editor = {
    isDestroyed: false,
    view: { dom: root, nodeDOM: (pos: number) => doms.get(pos) ?? null },
    state: {
      doc: {
        descendants: (cb: (node: { type: { name: string } }, pos: number) => unknown) => {
          for (const n of nodes) cb({ type: { name: n.name } }, n.pos);
        },
      },
    },
  } as unknown as Editor;
  return { editor, doms };
}

describe("pictureNodeAt", () => {
  it("finds an image node from the img inside its wrapper", () => {
    const { editor, doms } = fake([{ name: "paragraph", pos: 0 }, { name: "image", pos: 4 }]);
    expect(pictureNodeAt(editor, doms.get(4)?.querySelector("img") ?? null)).toBe(4);
  });
  it("finds detached entry art the same way", () => {
    const { editor, doms } = fake([{ name: "entryArt", pos: 9 }]);
    expect(pictureNodeAt(editor, doms.get(9)?.querySelector("img") ?? null)).toBe(9);
  });
  it("answers null for a click on anything that is not a picture", () => {
    const { editor, doms } = fake([{ name: "paragraph", pos: 0 }]);
    expect(pictureNodeAt(editor, doms.get(0)?.querySelector("img") ?? null)).toBeNull();
  });
  it("answers null for a target outside the editor", () => {
    const { editor } = fake([{ name: "image", pos: 4 }]);
    expect(pictureNodeAt(editor, document.createElement("img"))).toBeNull();
  });
});
