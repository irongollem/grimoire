import { describe, expect, it } from "vitest";
import { rollCutName } from "@/mapwright/lib/cut/cutNames";
import { rollPlaceName } from "@/mapwright/lib/place/madePlace";

const seeds = Array.from({ length: 200 }, (_, seed) => seed);

describe("rollCutName", () => {
  it("rolls every form round every anchor, the same for a seed (bug: a die stuck on one name, or a name that changes on redraw)", () => {
    const names = seeds.map((seed) => rollCutName(["Fish Row", "the Keep"], seed));
    const forms = ["Fish Row", "the Keep"].flatMap((a) => [a, `Corner of ${a}`, `Behind ${a}`, `Off ${a}`]);
    expect([...new Set(names)].sort()).toEqual([...forms].sort());
    expect(rollCutName(["Fish Row", "the Keep"], 7)).toBe(names[7]);
  });

  it("writes an anchor as it is (bug: a $ in a DM's name read as a replacement pattern)", () => {
    expect(seeds.slice(0, 20).every((seed) => rollCutName(["A$&B"], seed).includes("A$&B"))).toBe(true);
  });

  it("falls back to a place name with nothing to be called after (bug: 'Corner of undefined')", () => {
    expect(rollCutName([], 3)).toBe(rollPlaceName("wilds", 3));
  });
});
