// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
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
});
