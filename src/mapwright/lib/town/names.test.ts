import { describe, expect, it } from "vitest";
import { TRADES } from "@/mapwright/lib/town/nameParts";
import { makeLabels } from "@/mapwright/lib/town/names";
import type { Label, Road, Wall, Ward, WaterBody } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

type Input = Parameters<typeof makeLabels>[0];

const NEVER = 2;

/** A straight road 200 m long; `born` is when it became each class. */
function road(id: string, way: string, from: Point, born: [number, number, number, number]): Road {
  return {
    id,
    way,
    kind: "street",
    points: [from, [from[0] + 200, from[1]]],
    since: [
      [born[0], born[0]],
      [born[1], born[1]],
      [born[2], born[2]],
      [born[3], born[3]],
    ],
  };
}

function input(over: Partial<Input> = {}): Input {
  return {
    seed: 77,
    centre: [0, 0],
    crossing: null,
    roads: [],
    stems: new Map(),
    landmarks: [],
    squares: [],
    walls: [],
    wards: [],
    water: [],
    ...over,
  };
}

function find(labels: Label[], id: string): Label {
  const hit = labels.find((l) => l.id === id);
  if (!hit) throw new Error(`no label ${id}`);
  return hit;
}

const texts = (labels: Label[], id: string) => find(labels, id).texts;

const river = (x: number, half: number): WaterBody => ({
  id: `body${x}`,
  kind: "river",
  source: "seed",
  banks: [],
  course: {
    points: [
      [x, -500],
      [x, 500],
    ],
    halfWidth: [half, half],
  },
});

const wall = (ring: number, born: number, x: number): Wall => ({
  id: `wall${ring}`,
  ring,
  born,
  gates: [],
  towers: [],
  runs: [
    [
      [x - 10, -10],
      [x + 10, -10],
      [x + 10, 10],
      [x - 10, 10],
    ],
  ],
});

const ward = (kind: Ward["kind"], x: number, born: number): Ward => ({ id: `w${x}`, kind, seed: [x, 0], born });

describe("labels", () => {
  it("does not depend on the order of the inputs", () => {
    // Bug: a pick or a collision decided by array order, so the same recipe letters differently.
    const roads = Array.from({ length: 40 }, (_, i) =>
      road(`r${i}`, `w${i % 30}`, [i * 7, i * 31], [0.1 + (i % 3) / 10, NEVER, NEVER, NEVER]),
    );
    const base = input({
      roads,
      water: [river(-300, 6), river(300, 12)],
      walls: [wall(1, 0.8, 50), wall(0, 0.5, 0)],
      wards: [ward("slums", 90, 0.6), ward("docks", -90, 0.7)],
    });
    const shuffled = input({
      ...base,
      roads: [...roads].reverse(),
      water: [...base.water].reverse(),
      walls: [...base.walls].reverse(),
      wards: [...base.wards].reverse(),
    });
    expect(makeLabels(shuffled)).toEqual(makeLabels(base));
  });

  it("renames only the later way when two want one stem", () => {
    // Bug: the earlier way losing its name when a younger one collides with it.
    const early = road("a", "zz-early", [0, 0], [0.1, NEVER, NEVER, NEVER]);
    const late = road("b", "aa-late", [0, 500], [0.6, NEVER, NEVER, NEVER]);
    const stems = new Map([
      ["zz-early", "Temple"],
      ["aa-late", "Temple"],
    ]);
    const labels = makeLabels(input({ roads: [late, early], stems }));
    expect(texts(labels, "street:zz-early")[0].text).toBe("Temple Track");
    const other = texts(labels, "street:aa-late")[0].text.replace(" Track", "");
    expect(TRADES).toContain(other);
  });

  it("gives no two unnamed ways one trade word while there are words left", () => {
    // Bug: the collision check dropped; 30 draws from 34 words repeat.
    const roads = Array.from({ length: 30 }, (_, i) => road(`r${i}`, `w${i}`, [0, i * 40], [0.2, NEVER, NEVER, NEVER]));
    const names = makeLabels(input({ roads }))
      .filter((l) => l.kind === "street")
      .map((l) => l.texts[0].text);
    expect(new Set(names).size).toBe(30);
  });

  it.each(["Bridge", "High"])("keeps %s as given even when it is taken", (stem) => {
    // Bug: the two road names of a crossing being swapped for a trade word.
    const roads = [road("a", "one", [0, 0], [0.1, NEVER, NEVER, NEVER]), road("b", "two", [0, 90], [0.2, NEVER, NEVER, NEVER])];
    const labels = makeLabels(input({ roads, stems: new Map([["one", stem], ["two", stem]]) }));
    expect(texts(labels, "street:two")[0].text).toBe(`${stem} Track`);
  });

  it("promotes the suffix with the class, from when the way first reached it", () => {
    // Bug: the wrong suffix for a class, a NEVER entry lettered, or priority ignoring the class.
    const roads = [road("a", "w", [0, 0], [0.1, 0.3, 0.6, NEVER]), road("b", "w", [0, 50], [0.2, 0.25, NEVER, NEVER])];
    const labels = makeLabels(input({ roads, stems: new Map([["w", "Salt"]]) }));
    expect(texts(labels, "street:w")).toEqual([
      { born: 0.1, text: "Salt Track" },
      { born: 0.25, text: "Salt Lane" },
      { born: 0.6, text: "Salt Street" },
    ]);
    expect(find(labels, "street:w").priority).toBe(50);
  });

  it("letters a short way only when it has a name, along the longest road of a way", () => {
    // Bug: every stub getting a name, or the length threshold ignored for a named one.
    const stub: Road = { ...road("s", "stub", [0, 0], [0.1, NEVER, NEVER, NEVER]), points: [[0, 0], [139, 0]] };
    const named: Road = { ...stub, id: "n", way: "named" };
    const long = road("z", "two", [0, 300], [0.1, NEVER, NEVER, NEVER]);
    const short: Road = { ...long, id: "a", points: [[0, 0], [30, 0]] };
    const labels = makeLabels(input({ roads: [stub, named, short, long], stems: new Map([["named", "Keep"]]) }));
    expect(labels.filter((l) => l.kind === "street").map((l) => l.id)).toEqual(["street:named", "street:two"]);
    expect(find(labels, "street:two").along).toEqual(long.points);
  });

  it("replaces every entry of an overridden label and leaves the rest", () => {
    // Bug: an override that only renames the first stage, or leaks to other labels.
    const roads = [road("a", "w", [0, 0], [0.1, 0.3, NEVER, NEVER])];
    const labels = makeLabels(input({ roads, siteName: "Ashby", overrides: { "street:w": "The Shambles" } }));
    expect(texts(labels, "street:w")).toEqual([
      { born: 0.1, text: "The Shambles" },
      { born: 0.3, text: "The Shambles" },
    ]);
    expect(texts(labels, "town")).toEqual([{ born: 0, text: "Ashby" }]);
  });

  it("gives the site's river name to the widest river only", () => {
    // Bug: the first river in the array taking the name.
    const labels = makeLabels(input({ water: [river(-300, 6), river(300, 12)], riverName: "The Serre" }));
    expect(texts(labels, "water:600_-1000")[0].text).toBe("The Serre");
    expect(texts(labels, "water:-600_-1000")[0].text).toMatch(/^River /);
  });

  it("names each stage of a landmark and of the square", () => {
    // Bug: a shrine already called a temple, or the green already called a market.
    const ring: Point[] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ];
    const labels = makeLabels(
      input({
        landmarks: [
          { id: "k", kind: "keep", at: [100, 0], angle: 0, radius: 50, pin: null, stages: [
            { born: 0.3, form: "motte", parts: [] },
            { born: 0.5, form: "keep", parts: [] },
            { born: NEVER, form: "keep", parts: [] },
          ] },
          { id: "t", kind: "temple", at: [-100, 0], angle: 0, radius: 30, pin: null, stages: [
            { born: 0.1, form: "shrine", parts: [] },
            { born: 0.3, form: "temple", parts: [] },
          ] },
        ],
        squares: [{ id: "sq", stages: [{ born: 0.2, kind: "green", ring }, { born: 0.5, kind: "market", ring }] }],
      }),
    );
    expect(texts(labels, "landmark:keep:200_0").map((t) => t.text)).toEqual(["The Motte", "The Keep"]);
    const [shrine, temple] = texts(labels, "landmark:temple:-200_0").map((t) => t.text);
    expect(shrine).toMatch(/^Shrine of /);
    expect(temple).toBe(shrine.replace("Shrine", "Temple"));
    expect(texts(labels, "square:10_10")).toEqual([
      { born: 0.2, text: "The Green" },
      { born: 0.5, text: "Market" },
    ]);
  });

  it("places the districts", () => {
    // Bug: Old Town on the outer wall, Bridgefoot on the near bank, or a ward that never comes being lettered.
    const labels = makeLabels(
      input({
        crossing: [30, 40],
        walls: [wall(1, 0.8, 400), wall(0, 0.5, 5)],
        wards: [ward("temple", 70, 0.6), ward("market", 80, 0.2), ward("residential", 85, 0.2), ward("suburb", 90, NEVER)],
      }),
    );
    expect(labels.filter((l) => l.kind === "district").map((l) => l.id)).toEqual([
      "district:bridgefoot",
      "district:old-town",
      "district:temple:140_0",
    ]);
    expect(find(labels, "district:old-town")).toMatchObject({ at: [5, 0], texts: [{ born: 0.5, text: "Old Town" }] });
    // 60 m further along the 3-4-5 line from the centre through the crossing.
    expect(find(labels, "district:bridgefoot")).toMatchObject({ at: [66, 88], texts: [{ born: 0.7, text: "Bridgefoot" }] });
  });

  it("has no Bridgefoot when the centre is on the crossing", () => {
    // Bug: 0 / 0 putting NaN in the model.
    const labels = makeLabels(input({ crossing: [0, 0] }));
    expect(labels.map((l) => l.id)).toEqual(["town"]);
  });
});
