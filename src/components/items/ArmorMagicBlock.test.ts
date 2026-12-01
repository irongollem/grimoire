import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import ArmorMagicBlock from "@/components/items/ArmorMagicBlock.vue";
import type { ItemMechanics } from "@/types/itemRules.types";

const open = (mechanics: ItemMechanics) => mount(ArmorMagicBlock, { props: { mechanics } });
const last = (w: ReturnType<typeof open>) => w.emitted("update:mechanics")?.at(-1)?.[0];

describe("ArmorMagicBlock", () => {
  // Bug caught: writing the armor magic dropped the item's other mechanics, or an emptied one stayed as `armor: {}`.
  it("writes only its own part, and leaves it out when nothing is left", async () => {
    const passive = [{ kind: "ac_bonus" as const, add: [{ kind: "flat" as const, value: 1 }] }];
    const w = open({ passive });
    await w.findAll("input[type='checkbox']")[1].setValue(true);
    expect(last(w)).toEqual({ passive, armor: { no_strength: true } });
    const quiet = open({ passive, armor: { no_stealth_disadvantage: true } });
    await quiet.findAll("input[type='checkbox']")[0].setValue(false);
    expect(last(quiet)).toEqual({ passive });
  });

  // Bug caught: an emptied or zero Dexterity saved as a value the rules refuse.
  it("takes a whole number of Dexterity, and none when emptied", async () => {
    const w = open({});
    await w.find("input[type='number']").setValue("1");
    expect(last(w)).toEqual({ armor: { dex: 1 } });
    const set = open({ armor: { dex: 1 } });
    await set.find("input[type='number']").setValue("");
    expect(last(set)).toEqual({});
  });
});
