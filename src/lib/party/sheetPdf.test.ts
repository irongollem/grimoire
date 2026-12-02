// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";

// A real 1×1 white JPEG, so pdf-lib embeds it as it would a drawn page. The
// test DOM cannot paint, so the drawing itself is stood in for; what is under
// test is the PDF that comes out.
const JPEG =
  "data:image/jpeg;base64,/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKpAB//Z";

const h = vi.hoisted(() => ({ drawn: [] as string[], destroyed: 0 }));

// The library's own rule: a prepared context keeps the type it was created
// with, PNG unless told otherwise, even when it is handed to `domToJpeg`.
vi.mock("modern-screenshot", () => ({
  createContext: async (el: HTMLElement, opts: { type?: string }) => ({ id: el.id, type: opts.type ?? "image/png" }),
  domToJpeg: async (ctx: { id: string; type: string }) => {
    h.drawn.push(ctx.id);
    return ctx.type === "image/jpeg" ? JPEG : "data:image/png;base64,iVBORw0KGgo=";
  },
  destroyContext: () => {
    h.destroyed += 1;
  },
}));

import { sheetPagesToPdf } from "./sheetPdf";

function page(id: string): HTMLElement {
  const el = document.createElement("div");
  el.id = id;
  document.body.append(el);
  return el;
}

describe("sheetPagesToPdf", () => {
  it("draws every page, in order, onto a page of its own", async () => {
    h.drawn.length = 0;
    h.destroyed = 0;
    const bytes = await sheetPagesToPdf([page("front"), page("back")], "A4", { w: 794, h: 1123 });

    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(2);
    expect(h.drawn).toEqual(["front", "back"]);
    // Every drawing context is let go, or each export leaks a cloned page.
    expect(h.destroyed).toBe(2);
  });

  // ISO 216: A4 is 210 × 297 mm; ANSI A: Letter is 8.5 × 11 in. A PDF measures
  // in points, 72 to the inch, so 210 mm = 210 / 25.4 × 72 = 595.28 pt. A page
  // sized in millimetres read as points would print at about a third of size.
  it.each([
    ["A4", 595.28, 841.89],
    ["Letter", 612, 792],
  ] as const)("sizes a %s page to the paper, in points", async (size, w, h) => {
    const pdf = await PDFDocument.load(await sheetPagesToPdf([page("front")], size, { w: 800, h: 1100 }));
    const { width, height } = pdf.getPage(0).getSize();
    expect(width).toBeCloseTo(w, 1);
    expect(height).toBeCloseTo(h, 1);
  });
});
