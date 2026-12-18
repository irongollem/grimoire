import { describe, expect, it } from "vitest";
import { house, plan, rect, townWith, type Run } from "@/mapwright/lib/ink/cultureTestKit";
import { roofTint } from "@/mapwright/lib/ink/cultureTint";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { CULTURES, DEFAULT_MOOD, type Culture } from "@/mapwright/public/ink";
import { NEVER } from "@/mapwright/public/town";

const OTHERS = CULTURES.filter((culture) => culture !== "human");

describe("a city seen from far", () => {
  const cityTown = () => {
    const town = townWith(house("b1", rect(0, 0, 24, 8)));
    town.blocks = [{ id: "k1", born: 0, gone: NEVER, parent: null, ward: null, locked: false, ring: rect(-10, -10, 40, 30) }];
    return town;
  };
  const far = { view: { cx: 0, cy: 0, width: 1600 } };
  const extras = (culture: Culture, over: Partial<Run> = {}) => {
    const run = plan(culture, { town: cityTown(), ...far, ...over });
    return { calls: run.spy.calls, ops: run.list };
  };

  it("gives each non-human culture something of its own in the blocks, and the human none", () => {
    // Bug: the culture only changing the roofs, so at a city's height the four peoples draw alike.
    const sig = (culture: Culture, blocks: boolean) => {
      const town = cityTown();
      if (!blocks) town.blocks = [];
      return JSON.stringify(plan(culture, { town, ...far }).list, (_k, v) => (v instanceof Float32Array ? Array.from(v) : v));
    };
    expect(sig("human", true)).toBe(sig("human", false));
    for (const culture of OTHERS) expect(sig(culture, true)).not.toBe(sig(culture, false));
    expect(extras("human").calls.filter((c) => c.stroke.id === "culture-block")).toHaveLength(0);
    expect(extras("dwarven").calls.some((c) => c.stroke.id === "culture-block")).toBe(true);
  });

  it("puts nothing in a block that is not born, and nothing in a block a street split", () => {
    // Bug: courtyards drawn on blocks that do not stand yet.
    const unborn = cityTown();
    unborn.blocks[0].born = 0.9;
    expect(plan("dwarven", { town: unborn, t: 0.5, ...far }).spy.calls.some((c) => c.stroke.id === "culture-block")).toBe(false);
    const split = cityTown();
    split.blocks[0].gone = 0.4;
    expect(plan("dwarven", { town: split, t: 0.5, ...far }).spy.calls.some((c) => c.stroke.id === "culture-block")).toBe(false);
  });

  it("is not drawn when the sheet is close enough for yards", () => {
    // Bug: both the yards and the block extras drawn at a hamlet's height, doubling the trees.
    const run = plan("dwarven", { town: cityTown() });
    expect(run.spy.calls.some((c) => c.stroke.id === "culture-block")).toBe(false);
  });
});

describe("the roofs of a city seen from far", () => {
  const far = { view: { cx: 0, cy: 0, width: 1600 } };
  const tintFills = (culture: Culture) => {
    const want = roofTint(culture, moodSpec(DEFAULT_MOOD, HAND_SPECS.surveyor), 1)?.rgb;
    const town = townWith(house("b1", rect(0, 0, 24, 8)));
    return plan(culture, { town, ...far }).list.layers.ink.filter((op) => op.t === "fill" && !op.erase && want && op.rgb.join(",") === want.join(","));
  };

  it("is tinted over the stone of the dwarves, once, in the place of the slate, and not over a house of the other peoples", () => {
    // Bug: one more fill over every roof of a city of fifty thousand (a third more ink), or the dwarves' stone left with the human slate.
    expect(tintFills("dwarven")).toHaveLength(1);
    expect(tintFills("elven")).toHaveLength(0);
    expect(tintFills("halfling")).toHaveLength(0);
  });
});
