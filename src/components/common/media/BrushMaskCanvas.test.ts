// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import BrushMaskCanvas from "./BrushMaskCanvas.vue";

const h = vi.hoisted(() => ({ loadPicture: vi.fn() }));
vi.mock("@/lib/loadPicture", () => ({ loadPicture: h.loadPicture }));

const mountIt = () => mount(BrushMaskCanvas, { props: { src: "a.png", viewportLabel: "Picture" } });

describe("BrushMaskCanvas", () => {
  it("reports the picture's natural size once it has loaded", async () => {
    // Bug: the second caller never learned the picture's size, so it could not size what it sent.
    h.loadPicture.mockResolvedValue({ naturalWidth: 200, naturalHeight: 100 });
    const w = mountIt();
    await flushPromises();
    expect(w.emitted("loaded")?.[0]).toEqual([{ width: 200, height: 100 }]);
  });

  it("offers no selection before anything is painted", async () => {
    // Bug: an untouched canvas handed its caller an empty mask that read as a real selection.
    h.loadPicture.mockResolvedValue({ naturalWidth: 200, naturalHeight: 100 });
    const w = mountIt();
    await flushPromises();
    expect(w.vm.selection()).toBeNull();
  });

  it("says so, with the caller's words, when the picture cannot be loaded", async () => {
    // Bug: a failed load left "Loading the picture" on screen forever.
    h.loadPicture.mockRejectedValue(new Error("x"));
    const w = mount(BrushMaskCanvas, { props: { src: "a.png", viewportLabel: "Picture", failedText: "Gone." } });
    await flushPromises();
    expect(w.get('[role="alert"]').text()).toBe("Gone.");
  });
});
