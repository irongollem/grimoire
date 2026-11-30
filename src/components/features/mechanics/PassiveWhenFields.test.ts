// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import PassiveWhenFields from "./PassiveWhenFields.vue";
import PassiveListEditor from "./PassiveListEditor.vue";
import { newPassive } from "./passiveKinds";

describe("PassiveWhenFields item conditions", () => {
  const tick = (w: ReturnType<typeof mount>, label: string) => w.findAll("label").find((l) => l.text().includes(label))?.find("input");

  // Bug caught: a feature's effect offered "Needs attunement", a condition only an item can have.
  it("offers attunement and 'works without being worn' only for an item's effect", () => {
    expect(mount(PassiveWhenFields, { props: {} }).text()).not.toContain("Needs attunement");
    const item = mount(PassiveWhenFields, { props: { item: true } });
    expect(item.text()).toContain("Needs attunement");
    expect(item.text()).toContain("Works without being worn");
  });

  // Bug caught: the attunement tick saving `attuned: false` (which asks that the bearer is NOT attuned) instead of leaving it out.
  it("ticks attunement to true and unticks to leave the key out", async () => {
    const w = mount(PassiveWhenFields, { props: { item: true } });
    await tick(w, "Needs attunement")?.setValue(true);
    expect(w.emitted("update:when")?.at(-1)).toEqual(["attuned", true]);
    await tick(w, "Needs attunement")?.setValue(false);
    expect(w.emitted("update:when")?.at(-1)).toEqual(["attuned", undefined]);
  });

  // Bug caught: "works without being worn" saved as equipped: true (the opposite), so an Ioun stone stopped working from the pack.
  it("'works without being worn' saves equipped: false, and unticking leaves the key out", async () => {
    const w = mount(PassiveWhenFields, { props: { item: true } });
    await tick(w, "Works without being worn")?.setValue(true);
    expect(w.emitted("update:when")?.at(-1)).toEqual(["equipped", false]);
    await tick(w, "Works without being worn")?.setValue(false);
    expect(w.emitted("update:when")?.at(-1)).toEqual(["equipped", undefined]);
  });

  it("shows a stored condition as ticked", () => {
    const w = mount(PassiveWhenFields, { props: { item: true, when: { attuned: true, equipped: false } } });
    expect((tick(w, "Needs attunement")!.element as HTMLInputElement).checked).toBe(true);
    expect((tick(w, "Works without being worn")!.element as HTMLInputElement).checked).toBe(true);
  });
});

describe("PassiveListEditor", () => {
  // Bug caught: the item flag lost on the way down, so an item's effect had no attunement tick.
  it("hands the item flag to every effect's fields", () => {
    const effects = [newPassive("d20_mode")];
    expect(mount(PassiveListEditor, { props: { effects, item: true } }).text()).toContain("Needs attunement");
    expect(mount(PassiveListEditor, { props: { effects } }).text()).not.toContain("Needs attunement");
  });

  it("adds a blank effect, edits one in place and removes one", async () => {
    const effects = [newPassive("d20_mode"), newPassive("ac_bonus")];
    const w = mount(PassiveListEditor, { props: { effects, addLabel: "Add an effect" } });
    await w.findAll("button").find((b) => b.text() === "Add an effect")?.trigger("click");
    expect(w.emitted("update:effects")?.at(-1)?.[0]).toEqual([...effects, newPassive("d20_mode")]);
    await w.find('button[aria-label="Remove"]').trigger("click");
    expect(w.emitted("update:effects")?.at(-1)?.[0]).toEqual([effects[1]]);
  });
});
