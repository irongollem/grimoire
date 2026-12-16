import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import UsePips from "@/components/common/controls/UsePips.vue";

describe("UsePips", () => {
  // Bug caught: a read-only viewer (a caretaker) was given buttons that spend another player's uses.
  it("offers nothing to tap when read only, and says the count", () => {
    const w = mount(UsePips, { props: { label: "Second Wind", max: 3, used: 1, readonly: true } });
    expect(w.findAll("button")).toHaveLength(0);
    expect(w.get('[role="img"]').attributes("aria-label")).toBe("Second Wind: 2 of 3 left");
  });

  // Bug caught: the pips answered with the pip number instead of the new spent count, so tapping the last of 3 spent nothing.
  it("answers a tap with the new spent count, and calls a pip a use unless told otherwise", async () => {
    const w = mount(UsePips, { props: { label: "Second Wind", max: 3, used: 0 } });
    await w.get('button[aria-label="Second Wind: spend use 3"]').trigger("click");
    expect(w.emitted("set-used")).toEqual([[1]]);
  });
});
