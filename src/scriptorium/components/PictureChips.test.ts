// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import PictureChips from "./PictureChips.vue";

function rect(left: number, top: number, right: number, bottom: number): DOMRect {
  return { left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) };
}

function mountChips(over: { shown?: boolean; box?: DOMRect | null } = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  container.getBoundingClientRect = () => rect(100, 50, 900, 650);
  container.scrollTop = 40;
  const box = over.box === undefined ? rect(300, 200, 500, 400) : over.box;
  return mount(PictureChips, {
    props: { container, measure: () => box, shown: over.shown ?? true, remeasure: 0 },
  });
}

describe("PictureChips", () => {
  it("is not drawn when the picture cannot be edited or the workbench is open (shown false)", () => {
    expect(mountChips({ shown: false }).find("[data-testid=picture-chips]").exists()).toBe(false);
  });

  it("is not drawn when the picture has no box on screen", () => {
    expect(mountChips({ box: null }).find("[data-testid=picture-chips]").exists()).toBe(false);
  });

  it("anchors to the picture's top-right corner in the scrolled container's coordinates", () => {
    const style = mountChips().find<HTMLElement>("[data-testid=picture-chips]").element.style;
    // right 500 - container left 100 = 400; top 200 - container top 50 + scrollTop 40 = 190.
    expect([style.left, style.top]).toEqual(["400px", "190px"]);
  });

  it("each chip opens its own tool, and the first opens on the last-used tool", async () => {
    const w = mountChips();
    for (const id of ["illuminate", "crop", "edges", "grade", "wash"]) await w.find(`[data-testid=picture-chip-${id}]`).trigger("click");
    expect(w.emitted("open")).toEqual([[undefined], ["crop"], ["edges"], ["grade"], ["wash"]]);
  });
});
