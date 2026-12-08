import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import { h, ref } from "vue";
import AppRange from "./AppRange.vue";

function mountRange(initial: number, props: Record<string, unknown> = {}) {
  const model = ref(initial);
  const commits: number[] = [];
  const wrapper = mount({
    setup: () => () =>
      h(AppRange, {
        modelValue: model.value,
        "onUpdate:modelValue": (v: number) => (model.value = v),
        onCommit: (v: number) => commits.push(v),
        ...props,
      }),
  });
  return { wrapper, model, commits, input: wrapper.find("input") };
}

/** A drag as the browser reports it: `input` while moving. (VTU's setValue fires `change` for a range.) */
async function drag(input: ReturnType<typeof mountRange>["input"], value: string) {
  (input.element as HTMLInputElement).value = value;
  await input.trigger("input");
}

describe("AppRange", () => {
  // Bug: a range input's value is a string; "0.3" in a numeric model breaks every sum and comparison downstream.
  it("writes a number to the model on every move", async () => {
    const { model, input } = mountRange(0.5, { min: 0, max: 1, step: 0.1 });
    await drag(input, "0.3");
    expect(model.value).toBe(0.3);
  });

  // Bug: a caller that saves or records an undo step on release got one per pixel moved, or none at all.
  it("commits once, with the value, when the DM lets go", async () => {
    const { commits, input } = mountRange(10);
    await drag(input, "40");
    expect(commits).toEqual([]);
    await input.trigger("change");
    expect(commits).toEqual([40]);
  });

  // Bug: an arrow key fires input and change in one task, so a commit read from the model sent the old value.
  it("commits the new value when input and change arrive together, as an arrow key sends them", async () => {
    const { model, commits, input } = mountRange(10);
    await input.setValue("11");
    expect(model.value).toBe(11);
    expect(commits).toEqual([11]);
  });

  it("keeps the native defaults, so a converted site that set no step still moves in whole steps", () => {
    const el = mountRange(5).input.element as HTMLInputElement;
    expect([el.min, el.max, el.step]).toEqual(["0", "100", "1"]);
  });

  it("passes the label and the caller's width through to the input, over the recipe's own", () => {
    const { input } = mountRange(1, { "aria-label": "Brush size", class: "w-28" });
    expect(input.attributes("aria-label")).toBe("Brush size");
    expect(input.classes()).toContain("w-28");
    expect(input.classes()).not.toContain("w-full");
  });
});
