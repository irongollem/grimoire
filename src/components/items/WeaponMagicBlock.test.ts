// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import type { ItemMechanics } from "@/types/itemRules.types";
import WeaponMagicBlock from "./WeaponMagicBlock.vue";

const open = (mechanics: ItemMechanics) => mount(WeaponMagicBlock, { props: { mechanics } });
const last = (w: ReturnType<typeof open>) => w.emitted("update:mechanics")?.at(-1)?.[0];
const segment = (w: ReturnType<typeof open>, label: string) => w.findAll("button").find((b) => b.text() === label);

describe("WeaponMagicBlock", () => {
  // Bug caught: a +2 weapon needing four edits, or setting the bonus without making the damage magical.
  it("sets attack, damage and magical together from one +N choice, keeping the passive effects", async () => {
    const w = open({ passive: [{ kind: "ac_bonus", add: [{ kind: "flat", value: 1 }] }] });
    await segment(w, "+2")?.trigger("click");
    expect(last(w)).toEqual({ passive: [{ kind: "ac_bonus", add: [{ kind: "flat", value: 1 }] }], weapon: { attack: 2, damage: 2, magical: true } });
  });

  // Bug caught: choosing None leaving `weapon: {}` (or a 0 bonus) behind in the saved item.
  it("leaves `weapon` out once it is emptied", async () => {
    const w = open({ weapon: { attack: 1, damage: 1 } });
    await segment(w, "None")?.trigger("click");
    expect(last(w)).toEqual({});
    const unmagical = open({ weapon: { magical: true } });
    await unmagical.find('input[type="checkbox"]').setValue(false);
    expect(last(unmagical)).toEqual({});
  });

  // Bug caught: a mis-clicked +1 taken back with "None" leaving a plain sword magical, past resistance to nonmagical attacks.
  it("takes magical back with the preset that set it, and leaves a tick set by hand", async () => {
    const preset = open({ weapon: { attack: 1, damage: 1, magical: true } });
    await segment(preset, "None")?.trigger("click");
    expect(last(preset)).toEqual({});
    const byHand = open({ weapon: { magical: true } });
    await segment(byHand, "None")?.trigger("click");
    expect(last(byHand) ?? { weapon: { magical: true } }).toEqual({ weapon: { magical: true } });
  });

  // Bug caught: an emptied number field saved as 0 or NaN instead of being left out.
  it("leaves a bonus out when its field is cleared and keeps the other", async () => {
    const w = open({ weapon: { attack: 1, damage: 2 } });
    await w.findAll('input[type="number"]')[0].setValue("");
    expect(last(w)).toEqual({ weapon: { damage: 2 } });
  });

  // Bug caught: a bonus typed as 0 saved as `attack: 0`, an explicit key that says nothing.
  it("leaves a bonus of 0 out", async () => {
    const w = open({ weapon: { attack: 1, damage: 2 } });
    await w.findAll('input[type="number"]')[0].setValue("0");
    expect(last(w)).toEqual({ weapon: { damage: 2 } });
  });

  // Bug caught: crit 20 saved as `crit_from: 20`, an explicit key for the default.
  it("writes a wider critical range and drops it when set back to 20", async () => {
    const w = open({});
    await w.find("select").setValue("19");
    expect(last(w)).toEqual({ weapon: { crit_from: 19 } });
    const back = open({ weapon: { crit_from: 19 } });
    await back.find("select").setValue("20");
    expect(last(back)).toEqual({});
  });

  // Bug caught: extra damage that cannot be added, limited to a creature type, or removed again.
  it("adds, edits and removes extra damage", async () => {
    const w = open({});
    await w.findAll("button").find((b) => b.text() === "Add extra damage")?.trigger("click");
    expect(last(w)).toEqual({ weapon: { extra: [{ label: "Extra damage", dice: "1d6" }] } });
    const filled = open({ weapon: { extra: [{ label: "Bane", dice: "3d6" }] } });
    await filled.find('input[placeholder="e.g. dragon, fiend"]').setValue("Dragon, fiend");
    expect(last(filled)).toEqual({ weapon: { extra: [{ label: "Bane", dice: "3d6", against: ["dragon", "fiend"] }] } });
    // Bug caught: the second list of creature types writing over the first.
    const spared = open({ weapon: { extra: [{ label: "Bane", dice: "3d6", against: ["dragon"] }] } });
    await spared.find('input[placeholder="e.g. construct, undead"]').setValue("Undead");
    expect(last(spared)).toEqual({ weapon: { extra: [{ label: "Bane", dice: "3d6", against: ["dragon"], not_against: ["undead"] }] } });
    await filled.find('button[aria-label="Remove"]').trigger("click");
    expect(last(filled)).toEqual({});
  });

  // Bug caught: the type select writing "" so "the weapon's own" saved an invalid damage type.
  it("leaves the type out for the weapon's own and writes the choice flags", async () => {
    const w = open({ weapon: { extra: [{ label: "Flames", dice: "2d6", type: "fire" }] } });
    const selects = w.findAll("select");
    await selects[1].setValue("");
    expect(last(w)).toEqual({ weapon: { extra: [{ label: "Flames", dice: "2d6" }] } });
    const boxes = w.findAll('input[type="checkbox"]');
    await boxes[2].setValue(true);
    expect(last(w)).toEqual({ weapon: { extra: [{ label: "Flames", dice: "2d6", type: "fire", choice: true }] } });
  });

  it("shows the errors it is given", () => {
    expect(mount(WeaponMagicBlock, { props: { mechanics: {}, errors: ["mechanics.weapon.attack: bad"] } }).text()).toContain("mechanics.weapon.attack");
  });
});
