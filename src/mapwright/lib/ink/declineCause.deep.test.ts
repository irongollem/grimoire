import { describe, expect, it } from "vitest";
import { causeOf, falls, fallsAt, reachOf, stillLit, type FallContext } from "@/mapwright/lib/ink/decline";
import { houseState, houseWhere } from "@/mapwright/lib/ink/declineBuildings";
import { coreOf } from "@/mapwright/lib/ink/declineCore";
import { plateSentence } from "@/mapwright/lib/ink/plateLine";
import { fakeMeasurer } from "@/mapwright/lib/ink/opList";
import { buildScene } from "@/mapwright/lib/ink/scene";
import { TEST_SEED, TEST_VIEW, testTown } from "@/mapwright/lib/ink/testTown";
import { generateTown } from "@/mapwright/lib/town/generate";
import { momentAt, soulsSaid, timelineOf } from "@/mapwright/lib/townYears";
import { DEFAULT_MOOD, type Decline, type InkOptions } from "@/mapwright/public/ink";
import type { TownModel } from "@/mapwright/public/town";

const STEPS: Decline[] = ["waning", "ruined", "abandoned"];

const town: TownModel = generateTown({
  seed: 7,
  strokes: [],
  pins: [],
  population: 2600,
  order: null,
  sprawl: 0.5,
  fortification: 0.5,
  greenery: 0.5,
  locks: [],
});
const ctx: FallContext = { cause: "frost", core: coreOf(town) };
const reachOfHouse = (i: number) => {
  const [x, y] = houseWhere(ctx, town.buildings[i])!.at;
  return reachOf(ctx.core!, x, y);
};
const fallenIn = (decline: Decline, frost: boolean, pick: (reach: number) => boolean = () => true) => {
  const own = town.buildings.map((_, i) => i).filter((i) => pick(reachOfHouse(i)));
  const gone = own.filter((i) => houseState(decline, town.buildings[i].id, frost ? houseWhere(ctx, town.buildings[i]) : undefined) !== "whole");
  return gone.length / own.length;
};

describe("frost weights what falls by how far from the heart", () => {
  it.each(STEPS)("%s: the outskirts fall at a higher rate than the core", (decline) => {
    // Bug: the weighting ignored the position (or inverted it), so frost emptied the core before the edge.
    const outer = fallenIn(decline, true, (r) => r > 0.7);
    const inner = fallenIn(decline, true, (r) => r < 0.3);
    expect(outer).toBeGreaterThan(inner);
    expect(fallenIn(decline, false, (r) => r > 0.7)).toBeLessThan(outer);
  });

  it.each(STEPS)("%s: the town-wide fallen share stays near the plain step's", (decline) => {
    // Bug: weights that do not average out to one, so frost ruined far more (or fewer) houses than the step says.
    expect(Math.abs(fallenIn(decline, true) - fallenIn(decline, false))).toBeLessThan(0.08);
  });

  it("is exactly `falls` without a cause or without a heart", () => {
    // Bug: the plain drawing changed for a town with no cause (it must draw as before decline had causes).
    for (let i = 0; i < 400; i++) {
      for (const decline of STEPS) {
        expect(fallsAt(decline, undefined, `h${i}`, 0, 1, 1)).toBe(falls(decline, `h${i}`, 0));
        expect(fallsAt(decline, { cause: "frost" }, `h${i}`, 0.25, 1, 1)).toBe(falls(decline, `h${i}`, 0.25));
      }
    }
  });

  it("decides by the id's hash, so a thing keeps its fate when its weight grows", () => {
    // Bug: a fresh roll for the weighted decision, so a house standing in the plain town fell at random under frost.
    const core = { x: 0, y: 0, r: 100, mean: 0.3 };
    const edge = (id: string) => fallsAt("waning", { cause: "frost", core }, id, 0, 100, 0);
    const middle = (id: string) => fallsAt("waning", { cause: "frost", core }, id, 0, 0, 0);
    for (let i = 0; i < 300; i++) if (middle(`h${i}`)) expect(edge(`h${i}`)).toBe(true);
  });

  it("reaches 0 at the core, 1 at and past the edge", () => {
    // Bug: reach unclamped, so a far outlier weighted past the edge's.
    const core = { x: 10, y: 10, r: 100, mean: 0.3 };
    expect(reachOf(core, 10, 10)).toBe(0);
    expect(reachOf(core, 60, 10)).toBe(0.5);
    expect(reachOf(core, 500, 10)).toBe(1);
  });
});

describe("the heart of a town", () => {
  it("is the keep's place when there is one, else the middle of the houses, reaching the farthest house", () => {
    // Bug: the core always the centroid, so a keep on a hill is not where the town huddles.
    const base = testTown();
    const keep = { ...base.landmarks[0], kind: "keep" as const, at: [37, -12] as [number, number] };
    const withKeep = coreOf({ ...base, landmarks: [keep] });
    expect([withKeep.x, withKeep.y]).toEqual([37, -12]);
    const bare = coreOf({ ...base, landmarks: base.landmarks.filter((l) => l.kind !== "keep") });
    expect(bare.r).toBeGreaterThanOrEqual(1);
    expect(bare.x).not.toBe(37);
  });
});

describe("houses and lights agree under frost", () => {
  it.each(STEPS)("%s: a shell is dark, and the frost moved at least one house against the plain town", (decline) => {
    // Bug: houseState weighted by frost but stillLit asked the plain hash, so a shell glowed at night.
    let moved = 0;
    for (const b of town.buildings) {
      const where = houseWhere(ctx, b);
      if (houseState(decline, b.id, where) === "shell") expect(stillLit(decline, b.id, where)).toBe(false);
      if ((houseState(decline, b.id, where) !== "whole") !== (houseState(decline, b.id) !== "whole")) moved++;
    }
    expect(moved).toBeGreaterThan(0);
  });
});

describe("a cause is only a cause of a fall", () => {
  it("is none when nothing has fallen", () => {
    // Bug: a frost cause on an intact town changing its plate or its houses.
    expect(causeOf("none", "frost")).toBeUndefined();
    expect(causeOf("waning", "frost")).toBe("frost");
    expect(causeOf("ruined", undefined)).toBeUndefined();
  });

  const options = (over: Partial<InkOptions>): InkOptions => ({
    hand: "surveyor",
    paint: "watercolour",
    mood: DEFAULT_MOOD,
    culture: "human",
    decline: "none",
    units: "feet",
    labels: true,
    furniture: true,
    pins: [],
    title: {},
    ...over,
  });
  const scene = (over: Partial<InkOptions>) =>
    JSON.stringify(buildScene({ model: testTown(), t: 1, view: TEST_VIEW, size: { width: 1600, height: 1131 }, seed: TEST_SEED, options: options(over), measure: fakeMeasurer }).layers);

  it("draws a town with no decline identically whatever the cause", () => {
    // Bug: the cause read without asking the decline, so a healthy town drew frost plates and weighted lights.
    expect(scene({ cause: "frost" })).toBe(scene({}));
  });

  it("draws a fallen town differently under frost than plain", () => {
    // Bug: the cause set on the options never reached the drawing.
    expect(scene({ decline: "ruined", cause: "frost" })).not.toBe(scene({ decline: "ruined" }));
  });
});

describe("the plate names the cause", () => {
  // The maintainer, story 16: "the fall is something i need literally as in icewind dale population is dying from frost".
  it.each([
    ["village", "waning", "Village in the grip of frost  ·  about 480 souls"],
    ["town", "waning", "Town in the grip of frost  ·  about 480 souls"],
    ["city", "waning", "City in the grip of frost  ·  about 480 souls"],
    ["village", "ruined", "Ruins of a village in the frost"],
    ["town", "ruined", "Ruins of a town in the frost"],
    ["city", "ruined", "Ruins of a city in the frost"],
    ["village", "abandoned", "Village abandoned to the frost"],
    ["town", "abandoned", "Town abandoned to the frost"],
    ["city", "abandoned", "City abandoned to the frost"],
  ] as const)("a frost-struck %s that is %s reads %s", (band, decline, expected) => {
    // Bug: the plate kept the plain wording, or said "town" for every size.
    expect(plateSentence({ band, souls: "480 souls", decline, cause: "frost" }, true)).toBe(expected);
  });

  it("keeps the plain wording without a cause, and ignores a cause on a healthy town", () => {
    // Bug: a cause leaking into the plate of a town that has not fallen, or changing the plain strings.
    expect(plateSentence({ band: "town", souls: "480 souls", decline: "none", cause: "frost" }, true)).toBe("Town  ·  480 souls");
    expect(plateSentence({ band: "town", souls: "480 souls", decline: "ruined" }, true)).toBe("Ruins of a town");
    expect(plateSentence({ band: "city", souls: "480 souls", decline: "abandoned" }, false)).toBe("Abandoned city");
    expect(plateSentence({ band: "village", souls: "480 souls", decline: "waning" }, false)).toBe("Village of about 480 souls");
  });

  it("counts the same souls under frost as the plain step", () => {
    // Bug: frost counting its own souls, so the plate and the Year readout disagree.
    for (const d of STEPS) expect(soulsSaid(2790, d, "frost")).toBe(soulsSaid(2790, d));
  });
});

describe("the year keeps the cause only while the place stands fallen", () => {
  const line = timelineOf({ today: 1500, eraStart: 1000, peak: 2800, declineSince: 1472 });
  it("drops it before the decline began and passes it after", () => {
    // Bug: the cause carried back to years before the fall, drawing frost on a thriving town.
    expect(momentAt(1400, line, 2800, "ruined", "frost")?.cause).toBeUndefined();
    expect(momentAt(1480, line, 2800, "ruined", "frost")?.cause).toBe("frost");
    expect(momentAt(1480, line, 2800, "ruined")).not.toHaveProperty("cause");
  });
});
