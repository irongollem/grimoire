import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import GroupActionBar from "./GroupActionBar.vue";

const A = { id: "a", name: "Mira" };
const B = { id: "b", name: "Bram" };
const mountBar = () => mount(GroupActionBar, { props: { targets: [A, B] } });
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
});
