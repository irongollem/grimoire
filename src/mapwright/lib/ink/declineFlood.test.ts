import { describe, expect, it } from "vitest";
import { house, rect, townWith } from "@/mapwright/lib/ink/cultureTestKit";
import { inkFlood, reedsIn, uneven } from "@/mapwright/lib/ink/declineFlood";
import { awashPlan } from "@/mapwright/lib/ink/declineFloodHouses";
import { harmed, harmInput, houses } from "@/mapwright/lib/ink/declineHarmKit";
import { bridgeBroken, inkOvergrowth } from "@/mapwright/lib/ink/declineLand";
import { inkStanding } from "@/mapwright/lib/ink/inkMonk";
import { inkRoofs } from "@/mapwright/lib/ink/inkRoofs";
import { fakeMeasurer } from "@/mapwright/lib/ink/opList";
import { buildScene } from "@/mapwright/lib/ink/scene";
import { TEST_SEED, TEST_VIEW, testTown } from "@/mapwright/lib/ink/testTown";
import { DEFAULT_MOOD, type Hand, type InkOptions } from "@/mapwright/public/ink";
import { scar } from "@/mapwright/lib/ink/harmTestKit";

const water = harmed({ depth: () => 0.6 });

function flood(asked: Parameters<typeof harmInput>[1] = {}) {
  const drawn = harmInput(houses(), { harm: water, ...asked });
  inkFlood(drawn.input, drawn.sink);
  return drawn;
}

describe("flood water", () => {
  it("strays a shore only a few metres, however far from the middle of the map it lies", () => {
    // Bug: the stray scaled by a coordinate instead of the asked factor, so shores far out fly apart in shards.
    for (const corner of uneven(rect(400, 400, 440, 440))) {
      expect(Math.min(Math.abs(corner[0] - 400), Math.abs(corner[0] - 440), Math.abs(corner[1] - 400), Math.abs(corner[1] - 440))).toBeLessThan(4);
    }
  });

  it("says water in pen marks: a shore line and ripples", () => {
    // Bug: water laid as a wash only, so an ink sheet shows no flood.
    const drawn = flood({ inkOnly: true });
    expect(drawn.strokes("waterline").length).toBeGreaterThan(0);
    expect(drawn.strokes("ripple").length).toBeGreaterThan(0);
  });

  it("keeps the river's banks to be read inside the flood, and not under ice", () => {
    // Bug: the channel vanishes under the water, so nobody can say where the river was.
    const banks = (asked: Parameters<typeof harmInput>[1]) => {
      const town = townWith();
      town.water = testTown().water;
      const drawn = harmInput(town, { harm: water, ...asked });
      inkFlood(drawn.input, drawn.sink);
      return drawn.strokes("channel").length;
    };
    expect(banks({})).toBeGreaterThan(0);
    expect(banks({ decline: "ruined", cause: "frost" })).toBe(0);
    expect(banks({ harm: harmed({ depth: () => -1 }) })).toBe(0);
  });

  it("lays paper under the water, so the meadow does not turn it to mud", () => {
    // Bug: water washed straight over green and earth reads as a grey-green sheet.
    const ids = flood().washIds();
    expect(ids.indexOf("flood:under")).toBeGreaterThan(-1);
    expect(ids.indexOf("flood:under")).toBeLessThan(ids.indexOf("flood"));
  });

  it("puts no ring of water round a roof that is only a speck", () => {
    // Bug: at a city's height every flooded roof is outlined in dark water and reads as burned.
    const ring = (side: number) => {
      const drawn = harmInput(houses(), { harm: water });
      awashPlan({ input: drawn.input } as unknown as Parameters<typeof awashPlan>[0], [100, 100, 100 + side, 100, 100 + side, 100 + side, 100, 100 + side], 7);
      return drawn.strokes("awash").filter((c) => c.stroke.weight > 0).length;
    };
    expect(ring(8)).toBe(0);
    expect(ring(60)).toBeGreaterThan(0);
  });

  it("is ice with nothing flowing on it under frost", () => {
    // Bug: a painted flood rippling in the middle of the long winter.
    const drawn = flood({ decline: "ruined", cause: "frost" });
    expect(drawn.strokes("ripple")).toHaveLength(0);
    expect(drawn.washIds()).not.toContain("flood");
    expect(drawn.sink.layers.ink.some((op) => op.t === "fill" && !op.erase)).toBe(true);
  });

  it("wears rime inside its shore in winter", () => {
    // Bug: the season ignored by the flood.
    expect(flood({ mood: { season: "winter" } }).strokes("rime").length).toBeGreaterThan(0);
    expect(flood().strokes("rime")).toHaveLength(0);
  });

  it("takes reeds only in the shallows of an abandoned town", () => {
    // Bug: reeds in deep water, or in a town still lived in.
    const reeds = (depth: number, decline: "abandoned" | "ruined") => {
      const drawn = harmInput(houses(), { decline, harm: harmed({ depth: () => depth }) });
      reedsIn(drawn.input, drawn.sink);
      return drawn.strokes("reed").length;
    };
    expect(reeds(0.3, "abandoned")).toBeGreaterThan(0);
    expect(reeds(2, "abandoned")).toBe(0);
    expect(reeds(0.3, "ruined")).toBe(0);
  });

  it("grows no scrub or tree in water", () => {
    // Bug: overgrowth coming back in the middle of the flood.
    const grown = (depth: number) => {
      const drawn = harmInput(townWith(house("h", rect(200, 200, 210, 208))), { decline: "abandoned", harm: harmed({ depth: () => depth }) });
      inkOvergrowth(drawn.input, drawn.sink);
      return drawn.spy.calls.length + drawn.washes.length + drawn.sink.layers.ink.length;
    };
    expect(grown(-1)).toBeGreaterThan(0);
    expect(grown(2)).toBe(0);
  });

  it("rings a house standing in water, and not one on ice or dry ground", () => {
    // Bug: a flooded house left looking dry.
    const rings = (asked: Parameters<typeof harmInput>[1]) => {
      const drawn = harmInput(houses(), asked);
      inkRoofs(drawn.input, drawn.sink);
      return drawn.strokes("awash").length;
    };
    expect(rings({ harm: water })).toBeGreaterThan(0);
    expect(rings({ harm: harmed({ depth: () => -1 }) })).toBe(0);
    expect(rings({ harm: water, decline: "ruined", cause: "frost" })).toBe(0);
  });

  it("carries off every bridge it covers once a town is abandoned", () => {
    // Bug: bridges crossing the flood untouched.
    const down = (harm: ReturnType<typeof harmed>) => {
      const { input } = harmInput(houses(), { decline: "abandoned", harm });
      return Array.from({ length: 30 }, (_, i) => bridgeBroken(input, `b${i}`, [0, 0])).filter(Boolean).length;
    };
    expect(down(water)).toBe(30);
    expect(down(harmed())).toBeLessThan(30);
  });
});

const OPTIONS: InkOptions = { hand: "quill", paint: "watercolour", mood: DEFAULT_MOOD, culture: "human", decline: "none", units: "metres", labels: false, furniture: false, pins: [], title: {} };
const SCARS = [scar("flooded", [[-40, 0]], 45), scar("burned", [[45, 0]], 45)];
const scene = (options: Partial<InkOptions>) =>
  buildScene({ model: testTown(), t: 1, view: TEST_VIEW, size: { width: 1600, height: 1131 }, seed: TEST_SEED, options: { ...OPTIONS, ...options }, measure: fakeMeasurer });

/** Every number of every op, as they were drawn. */
function numbers(value: unknown, out: number[] = []): number[] {
  if (typeof value === "number") out.push(value);
  else if (value instanceof Float32Array) for (const n of value) out.push(n);
  else if (value && typeof value === "object") for (const item of Object.values(value)) numbers(item, out);
  return out;
}

describe("a painted flood and burn in a whole scene", () => {
  it("ghosts the ground under the water before anything stands on it", () => {
    // Bug: the erase laid after the roofs, so the houses fade with the street.
    const ink = scene({ scars: SCARS }).layers.ink;
    const ghost = ink.findIndex((op) => op.t === "fill" && op.erase && op.alpha === 0.6);
    expect(ghost).toBeGreaterThan(-1);
    expect(ink.length - ghost).toBeGreaterThan(ghost / 10);
  });

  it.each(["surveyor", "quill", "monk"] as Hand[])("%s draws it at night in winter with no broken number, twice alike", (hand) => {
    // Bug: a NaN from a zero-length edge, or noise taken from anything but the place.
    const options = { hand, scars: SCARS, mood: { ...DEFAULT_MOOD, light: "night", season: "winter" } } as const;
    const first = numbers(scene(options).layers);
    expect(first.every(Number.isFinite)).toBe(true);
    expect(numbers(scene(options).layers)).toEqual(first);
  });
});

describe("houses in the flood, seen from the side", () => {
  it("stands water against the foot of a whole house, awash or drowned, and none against a dry one", () => {
    // Bug: the monk's view asking only the decline, so a flooded town stands on dry ground.
    const banded = (depth: number) => {
      const drawn = harmInput(houses(), { harm: harmed({ depth: () => depth }), hand: "monk" });
      inkStanding(drawn.input, drawn.sink);
      return drawn.washIds().filter((id) => id === "standing-water").length;
    };
    expect(banded(-1)).toBe(0);
    expect(banded(0.5)).toBe(houses().buildings.length);
    expect(banded(2)).toBe(houses().buildings.length);
  });
});
