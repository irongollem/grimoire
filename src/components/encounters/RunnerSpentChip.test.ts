import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import RunnerSpentChip from "@/components/encounters/RunnerSpentChip.vue";

describe("RunnerSpentChip", () => {
  it("a used chip stays a pressed button reading '<Label> used', not struck-through plain text", () => {
    const w = mount(RunnerSpentChip, { props: { label: "Reaction", used: true } });
    const btn = w.get("button");
    expect(btn.attributes("aria-pressed")).toBe("true");
    expect(btn.text()).toBe("Reaction used");
    expect(btn.classes()).toContain("border"); // outline variant chrome, so it still reads as a button
    expect(btn.classes()).not.toContain("line-through");
    expect(w.get("span.line-through").text()).toBe("Reaction used");
  });

  it("an unused chip is not pressed and shows the bare label", () => {
    const w = mount(RunnerSpentChip, { props: { label: "Reaction", used: false } });
    expect(w.get("button").attributes("aria-pressed")).toBe("false");
    expect(w.text()).toBe("Reaction");
    expect(w.find(".line-through").exists()).toBe(false);
  });

  it("a click on a used chip emits toggle, so the spend can be undone", async () => {
    const w = mount(RunnerSpentChip, { props: { label: "Action", used: true } });
    await w.get("button").trigger("click");
    expect(w.emitted("toggle")).toHaveLength(1);
  });
});
