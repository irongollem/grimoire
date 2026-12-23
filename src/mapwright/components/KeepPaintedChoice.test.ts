import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import KeepPaintedChoice from "@/mapwright/components/KeepPaintedChoice.vue";

type Ask = { ask: (why: "moved" | "changed") => Promise<string | null> };
const labels = () => [...document.body.querySelectorAll("button")].map((b) => b.textContent?.trim());
let wrapper: ReturnType<typeof mount> | null = null;
const mounted = () => (wrapper = mount(KeepPaintedChoice, { attachTo: document.body }));

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  document.body.innerHTML = "";
});

describe("KeepPaintedChoice", () => {
  // Bug: a moved frame still offered the painting, whose pins would sit on the wrong ground.
  it("offers the painting only when the frame has not moved", async () => {
    const vm = mounted().vm as unknown as Ask;
    void vm.ask("moved");
    await flushPromises();
    expect(labels()).not.toContain("Keep the painting");
    void vm.ask("changed");
    await flushPromises();
    expect(labels()).toContain("Keep the painting");
  });

  // Bug: leaving with the question open left Keep busy for ever.
  it("answers no when it goes away unanswered", async () => {
    const w = mounted();
    const answer = (w.vm as unknown as Ask).ask("changed");
    w.unmount();
    wrapper = null;
    expect(await answer).toBeNull();
  });
});
