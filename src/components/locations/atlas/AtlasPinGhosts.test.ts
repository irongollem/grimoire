// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { defineComponent, h } from "vue";
import { describe, expect, it, vi } from "vitest";
import AtlasPinGhosts from "./AtlasPinGhosts.vue";

describe("AtlasPinGhosts", () => {
  // Bug: a ghost put on a drawn building looking like a spread one, so "marked on it" marks nothing.
  it("marks the ghosts that stand on a drawn building", () => {
    const ghosts = [
      { id: "a", x: 0.1, y: 0.1, matched: true },
      { id: "b", x: 0.5, y: 0.5, matched: false },
    ];
    const w = mount(AtlasPinGhosts, { props: { ghosts, nameOf: (id: string) => id, scale: 1, toImageFraction: () => null } });
    const [a, b] = w.findAll('[data-testid="placing-ghost"]');
    expect(a.attributes("data-matched")).toBe("true");
    expect(b.attributes("data-matched")).toBeUndefined();
  });

  // A finger on a ghost, as the frame sees it: its own pointerdown handler is the pan and pinch.
  function mountInFrame(onFrameDown: () => void, onMove: (...a: unknown[]) => void) {
    const ghosts = [{ id: "a", x: 0.1, y: 0.1, matched: false }];
    const Frame = defineComponent({
      setup: () => () =>
        h("div", { onPointerdown: onFrameDown }, [
          h(AtlasPinGhosts, { ghosts, nameOf: (id: string) => id, scale: 1, toImageFraction: (x: number, y: number) => ({ x: x / 100, y: y / 100 }), onMove }),
        ]),
    });
    return mount(Frame, { attachTo: document.body });
  }
  const touch = (type: string, pointerId: number, clientX: number, clientY: number) =>
    window.dispatchEvent(new PointerEvent(type, { pointerId, pointerType: "touch", clientX, clientY, bubbles: true }));

  // Bug: a touch drag on a ghost also panning the map under it (the frame's pointerdown seeing the touch).
  it("moves a ghost with a touch drag and leaves the map's own pan out of it", () => {
    const frameDown = vi.fn();
    const move = vi.fn();
    const w = mountInFrame(frameDown, move);
    w.get('[data-testid="placing-ghost"]').element.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 7, pointerType: "touch", bubbles: true }));
    touch("pointermove", 7, 40, 60);
    expect(move).toHaveBeenCalledWith("a", { x: 0.4, y: 0.6 });
    expect(frameDown).not.toHaveBeenCalled();
    w.unmount();
  });

  // Bug: a second finger (the map's pinch) dragging the ghost along with it.
  it("ignores another finger while one holds the ghost", () => {
    const move = vi.fn();
    const w = mountInFrame(vi.fn(), move);
    w.get('[data-testid="placing-ghost"]').element.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 7, pointerType: "touch", bubbles: true }));
    touch("pointermove", 8, 90, 90);
    expect(move).not.toHaveBeenCalled();
    w.unmount();
  });

  // Bug: a touch the system cancels leaving the ghost stuck to the next finger that moves.
  it.each(["pointerup", "pointercancel"])("lets go of the ghost on %s", (end) => {
    const move = vi.fn();
    const w = mountInFrame(vi.fn(), move);
    w.get('[data-testid="placing-ghost"]').element.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 7, pointerType: "touch", bubbles: true }));
    touch(end, 7, 10, 10);
    touch("pointermove", 7, 50, 50);
    expect(move).not.toHaveBeenCalled();
    w.unmount();
  });
});
