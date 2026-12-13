import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import GroupActionBar from "./GroupActionBar.vue";

const A = { id: "a", name: "Mira" };
const B = { id: "b", name: "Bram" };
const mountBar = (props: { disabledReason?: string } = {}) => mount(GroupActionBar, { props: { targets: [A, B], ...props } });
type Bar = ReturnType<typeof mountBar>;
const button = (w: Bar, label: string) => w.findAll("button").find((b) => b.text() === label)!;
const type = (w: Bar, amount: number) => w.find("input[type=number]").setValue(amount);

describe("GroupActionBar", () => {
  // Bug: a hero who was unticked is still halved, or comes back already marked as saved.
  it("forgets a save for a hero who leaves the selection", async () => {
    const w = mountBar();
    await type(w, 7);
    await button(w, "Mira").trigger("click");
    await button(w, "Bram").trigger("click");
    await w.setProps({ targets: [B] });
    await w.setProps({ targets: [A, B] });
    await button(w, "Damage").trigger("click");
    expect(w.emitted("damage")).toEqual([[{ amount: 7, savedIds: ["b"] }]]);
  });

  // Bug: Damage with an empty box sends a zero hit to the whole selection.
  it("offers no damage without an amount", async () => {
    const w = mountBar();
    expect(button(w, "Damage").attributes("disabled")).toBeDefined();
    await type(w, 3);
    expect(button(w, "Damage").attributes("disabled")).toBeUndefined();
  });

  // Bug: a test run offers actions that look like they worked and wrote nothing.
  it("is off, with the reason shown, when the caller says why", async () => {
    const w = mountBar({ disabledReason: "A test run is on. Nothing is written to sheets." });
    await type(w, 3);
    await w.find("select").setValue("Prone");
    for (const label of ["Damage", "Heal", "Add condition"]) await button(w, label).trigger("click");
    expect(w.text()).toContain("A test run is on");
    expect(w.emitted("damage")).toBeUndefined();
    expect(w.emitted("heal")).toBeUndefined();
    expect(w.emitted("condition")).toBeUndefined();
  });
});
