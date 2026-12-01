// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import { newPassive } from "@/components/features/mechanics/passiveKinds";
import ItemEffectsBlock from "./ItemEffectsBlock.vue";

describe("ItemEffectsBlock", () => {
  // Bug caught: the Effects section missing the item-only conditions, so a Ring of Protection could not ask for attunement.
  it("lists an item's effects with the item conditions", () => {
    const w = mount(ItemEffectsBlock, { props: { mechanics: { passive: [newPassive("ac_bonus")] } } });
    expect(w.text()).toContain("Effects");
    expect(w.text()).toContain("Needs attunement");
  });

  // Bug caught: removing the last effect saving `{ passive: [] }`, which the rules read as an item with an (empty) magic.
  it("saves {} when the last effect is removed, and the effect when one is added", async () => {
    const w = mount(ItemEffectsBlock, { props: { mechanics: { passive: [newPassive("ac_bonus")] } } });
    await w.find('button[aria-label="Remove"]').trigger("click");
    expect(w.emitted("update:mechanics")?.at(-1)).toEqual([{}]);
    const empty = mount(ItemEffectsBlock, { props: { mechanics: {} } });
    await empty.findAll("button").find((b) => b.text() === "Add an effect")?.trigger("click");
    expect(empty.emitted("update:mechanics")?.at(-1)).toEqual([{ passive: [newPassive("d20_mode")] }]);
  });

  // Bug caught: editing the effects replacing the whole mechanics, wiping a weapon's own magic.
  it("keeps the weapon magic when the effects change", async () => {
    const w = mount(ItemEffectsBlock, { props: { mechanics: { passive: [newPassive("ac_bonus")], weapon: { attack: 1 } } } });
    await w.find('button[aria-label="Remove"]').trigger("click");
    expect(w.emitted("update:mechanics")?.at(-1)).toEqual([{ weapon: { attack: 1 } }]);
  });

  it("shows the errors it is given", () => {
    expect(mount(ItemEffectsBlock, { props: { mechanics: {}, errors: ["mechanics.passive[0].kind: unknown"] } }).text()).toContain("mechanics.passive[0]");
  });
});
