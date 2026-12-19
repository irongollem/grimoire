import { describe, expect, it } from "vitest";
import { TRADES } from "@/mapwright/lib/town/nameParts";
import { generateTown } from "@/mapwright/lib/town/generate";
import { makeLabels } from "@/mapwright/lib/town/names";
import type { Label, Landmark, Lot, Road, Wall, Ward, WaterBody } from "@/mapwright/public/town";
import type { Point, Seed } from "@/mapwright/public/types";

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
    mainSquare: "sq",
    walls: [],
    wards: [],
    water: [],
    lots: [],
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
  area: [],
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
  kind: "stone",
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

/** Houses on a grid every 30 m across the square of half-size `half`, east of `from` only. */
function lotsAcross(half: number, from = -Infinity): Lot[] {
  const out: Lot[] = [];
  for (let x = -half; x <= half; x += 30) {
    for (let y = -half; y <= half; y += 30) {
      if (x < from) continue;
      out.push({
        id: `lot${x}_${y}`,
        born: 0,
        ring: [[x - 4, y - 4], [x + 4, y - 4], [x + 4, y + 4], [x - 4, y + 4]],
        frontage: [[x - 4, y - 4], [x + 4, y - 4]],
        road: "r",
        block: null,
        ward: null,
        garden: null,
      });
    }
  }
  return out;
}

const ward = (kind: Ward["kind"], x: number, born: number): Ward => ({ id: `w${x}`, kind, seed: [x, 0], born });

describe("labels", () => {

  it("names what is born between 20,000 and 50,000 souls, and nothing born after the clock ends", () => {
    // Bug: a "born <= 1" that drops a street, landmark, square, belt or ward the city only gets past 20,000.
    const late: Landmark = {
      id: "temple1",
      kind: "temple",
      at: [30, 30],
      angle: 0,
      radius: 10,
      pin: null,
      stages: [{ born: 1.2, form: "shrine", parts: [] }],
    };
    const after: Landmark = { ...late, id: "temple2", at: [60, 30], stages: [{ born: NEVER, form: "shrine", parts: [] }] };
    const labels = makeLabels(
      input({
        roads: [road("r1", "w1", [0, 0], [1.2, NEVER, NEVER, NEVER]), road("r2", "w2", [0, 50], [NEVER, NEVER, NEVER, NEVER])],
        landmarks: [late, after],
        squares: [{ id: "sq", stages: [{ born: 1.25, kind: "green", ring: [[0, 0], [10, 0], [10, 10]] }] }],
        walls: [wall(0, 0.5, 0), wall(1, 1.2, 50)],
        lots: lotsAcross(120),
        wards: [ward("slums", 90, 1.1), ward("docks", -90, NEVER)],
      }),
    );
    const born = (kind: Label["kind"]) => labels.filter((l) => l.kind === kind).flatMap((l) => l.texts.map((t) => t.born));
    expect(born("street")).toEqual([1.2]);
    expect(born("landmark")).toEqual([1.2]);
    expect(born("square")).toEqual([1.25]);
    expect(born("district").sort()).toEqual([0.5, 1.1, 1.2]);
  });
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

  it("holds a locked name in every stage, over the generated one and under the DM's own", () => {
    // Bug: a lock whose names follow the seed, or one that overrules a rename the DM made after locking.
    const roads = [road("a", "w", [0, 0], [0.1, 0.3, NEVER, NEVER])];
    const locked = new Map([["street:w", [{ born: 0.5, text: "Old Lane" }, { born: 0.9, text: "Old Street" }]]]);
    const held = makeLabels(input({ roads, stems: new Map([["w", "Salt"]]), locked }));
    expect(texts(held, "street:w")).toEqual([{ born: 0.5, text: "Old Lane" }, { born: 0.9, text: "Old Street" }]);
    const renamed = makeLabels(input({ roads, locked, overrides: { "street:w": "The Shambles" } }));
    expect(texts(renamed, "street:w")).toEqual([{ born: 0.5, text: "The Shambles" }, { born: 0.9, text: "The Shambles" }]);
  });

  it("letters a locked short way, and gives a generated way that would take its stem the next word", () => {
    // Bug: a locked name left off a way too short to be named, or two ways with one stem.
    const long = road("z", "gen", [0, 300], [0.1, NEVER, NEVER, NEVER]);
    const stub: Road = { ...road("s", "stub", [0, 0], [0.1, NEVER, NEVER, NEVER]), points: [[0, 0], [30, 0]] };
    const stem = "Cobbler";
    const clash = makeLabels(input({ roads: [long], stems: new Map([["gen", stem]]) }));
    expect(texts(clash, "street:gen")[0].text).toBe("Cobbler Track");
    const locked = new Map([["street:stub", [{ born: 0.1, text: "Cobbler Track" }]]]);
    const labels = makeLabels(input({ roads: [stub, long], stems: new Map([["gen", stem]]), locked }));
    expect(texts(labels, "street:stub")).toEqual([{ born: 0.1, text: "Cobbler Track" }]);
    expect(texts(labels, "street:gen")[0].text).not.toBe("Cobbler Track");
  });

  it("gives a site river's name to the widest river when no course starts where the site's did", () => {
    // Bug: a river painted over the site's loses its name, or the first river in the array takes it.
    const siteRivers = [{ name: "The Serre", enter: [3200, 3200] as Point }];
    const labels = makeLabels(input({ water: [river(-300, 6), river(300, 12)], siteRivers }));
    expect(texts(labels, "water:600_-1000")[0].text).toBe("The Serre");
    expect(texts(labels, "water:-600_-1000")[0].text).toMatch(/^River /);
  });

  it("letters the market place and no small open place, unless a lock holds that square's name", () => {
    // Bug: every churchyard and garden lettered "The Green" across the map.
    const at = (x: number): Point[] => [[x, 0], [x + 10, 0], [x + 10, 10], [x, 10]];
    const open = (id: string, x: number) => ({ id, stages: [{ born: 0.2, kind: "green" as const, ring: at(x) }] });
    const squares = [open("sq", 0), open("small", 100), open("held", 200)];
    const locked = new Map([["square:410_10", [{ born: 0.2, text: "Old Cross" }]]]);
    const labels = makeLabels(input({ squares, locked }));
    expect(labels.filter((l) => l.kind === "square").map((l) => l.ref).sort()).toEqual(["held", "sq"]);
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

  it("prints no ward name twice, and an older ward keeps its name", () => {
    const suburbs = (count: number) =>
      Array.from({ length: count }, (_, i) => ward("suburb", 100 * (i + 1), 0.1 + i / 100));
    const named = (count: number) =>
      makeLabels(input({ wards: suburbs(count) }))
        .filter((l) => l.id.startsWith("district:suburb:"))
        .map((l) => [l.ref, l.texts[0].text]);
    const many = named(9);
    const texts = many.map(([, text]) => text);
    expect(new Set(texts).size).toBe(texts.length);
    // Six suburb names exist, so three of the nine go unnamed.
    expect(texts).toHaveLength(6);
    for (const entry of named(4)) expect(many).toContainEqual(entry);
  });

  it("places the districts", () => {
    // Bug: Old Town on the outer wall, Bridgefoot on the near bank, or a ward that never comes being lettered.
    const labels = makeLabels(
      input({
        crossing: [30, 40],
        walls: [wall(1, 0.8, 400), wall(0, 0.5, 5)],
        lots: lotsAcross(450),
        wards: [ward("temple", 70, 0.6), ward("market", 80, 0.2), ward("residential", 85, 0.2), ward("suburb", 90, NEVER)],
      }),
    );
    expect(labels.filter((l) => l.kind === "district").map((l) => l.id)).toEqual([
      "district:belt:1",
      "district:bridgefoot",
      "district:old-town",
      "district:temple:140_0",
    ]);
    expect(find(labels, "district:old-town")).toMatchObject({ at: [5, 0], texts: [{ born: 0.5, text: "Old Town" }] });
    // 60 m further along the 3-4-5 line from the centre through the crossing.
    expect(find(labels, "district:bridgefoot")).toMatchObject({ at: [66, 88], texts: [{ born: 0.7, text: "Bridgefoot" }] });
  });

  it("names Bridgefoot on its own bank of the river, with both ends of its span", () => {
    // Bug: Bridgefoot attached to the nearest ward across the water, or its span running over the river.
    const labels = makeLabels(
      input({ crossing: [30, 40], water: [river(60, 4)], wards: [ward("market", 50, 0.2), ward("residential", 120, 0.2)] }),
    );
    const foot = find(labels, "district:bridgefoot");
    expect(foot.ref).toBe("w120");
    if (!foot.span) throw new Error("no span");
    for (const [x] of foot.span) expect(x).toBeGreaterThan(60);
  });

  it("has no Bridgefoot when the centre is on the crossing", () => {
    // Bug: 0 / 0 putting NaN in the model.
    const labels = makeLabels(input({ crossing: [0, 0] }));
    expect(labels.map((l) => l.id)).toEqual(["town"]);
  });

  /** A square ring of half-size `r` round the origin. */
  const square = (ring: number, born: number, r: number): Wall => ({
    ...wall(ring, born, 0),
    runs: [
      [
        [-r, -r],
        [r, -r],
        [r, r],
        [-r, r],
      ],
    ],
  });

  it("names every belt between wall rings, born with the wall that closes it", () => {
    // Bug: only the old town lettered, a belt dated by the wrong wall, or its name outside the belt.
    const walls = [square(2, 0.9, 300), square(0, 0.4, 100), square(1, 0.6, 200)];
    const labels = makeLabels(input({ walls, lots: lotsAcross(320) }));
    expect(labels.filter((l) => l.kind === "district").map((l) => [l.id, l.ref, l.texts])).toEqual([
      ["district:belt:1", "wall1", [{ born: 0.6, text: "Inner City" }]],
      ["district:belt:2", "wall2", [{ born: 0.9, text: "Outer City" }]],
      ["district:old-town", "wall0", [{ born: 0.4, text: "Old Town" }]],
    ]);
    const chebyshev = ([x, y]: Point) => Math.max(Math.abs(x), Math.abs(y));
    for (const [id, inner, outer] of [
      ["district:belt:1", 100, 200],
      ["district:belt:2", 200, 300],
    ] as const) {
      const { at, span } = find(labels, id);
      if (!at || !span) throw new Error("no place");
      for (const p of [at, ...span]) {
        expect(chebyshev(p)).toBeGreaterThan(inner);
        expect(chebyshev(p)).toBeLessThan(outer);
      }
      expect(span[0][0]).toBeLessThanOrEqual(span[1][0]);
      expect(Math.hypot(span[1][0] - span[0][0], span[1][1] - span[0][1])).toBeGreaterThan(80);
    }
  });

  it("names a belt among its houses, not where the belt is widest but empty", () => {
    // Bug: the name set where the belt is widest as seen from the centre, which on a side the town has hardly
    // reached is empty fields (seed 42 at 50,000 lettered OUTER CITY there).
    const walls = [square(0, 0.4, 100), square(1, 0.6, 200), square(2, 0.9, 300)];
    // Houses in one small cluster in the west, across both belts: the belt is as wide in the east, and empty.
    const lots = lotsAcross(320).filter((lot) => lot.ring[0][0] < -120 && lot.ring[0][0] > -260 && Math.abs(lot.ring[0][1]) < 45);
    expect(lots.length).toBeGreaterThan(8);
    const labels = makeLabels(input({ walls, lots }));
    for (const id of ["district:belt:1", "district:belt:2"]) {
      const { at, span } = find(labels, id);
      if (!at || !span) throw new Error("no place");
      for (const [x, y] of [at, ...span]) {
        const gap = Math.min(...lots.map((lot) => Math.hypot(lot.ring[0][0] + 4 - x, lot.ring[0][1] + 4 - y)));
        expect(gap, `${id} at ${Math.round(x)},${Math.round(y)}`).toBeLessThanOrEqual(45);
      }
    }
  });

  it("leaves a belt with no houses at all unnamed", () => {
    // Bug: a belt of empty ground lettered where it is widest.
    const labels = makeLabels(input({ walls: [square(0, 0.4, 100), square(1, 0.6, 200)] }));
    expect(labels.some((l) => l.id === "district:belt:1")).toBe(false);
  });

  it("lets the DM rename a belt", () => {
    // Bug: belt labels added after the overrides are applied.
    const labels = makeLabels(
      input({
        walls: [square(0, 0.4, 100), square(1, 0.6, 200)],
        lots: lotsAcross(220),
        overrides: { "district:belt:1": "Eelmarket" },
      }),
    );
    expect(texts(labels, "district:belt:1")).toEqual([{ born: 0.6, text: "Eelmarket" }]);
  });

  it("spaces a ward's name along its long axis, between its neighbours, reading left to right", () => {
    // Bug: a span that stays level whatever the shape, runs into the next ward, or reads backwards.
    const at = (id: string, x: number, y: number, kind: Ward["kind"]): Ward => ({ id, kind, seed: [x, y], born: 0.5 });
    const labels = makeLabels(
      input({
        wards: [
          at("mid", 0, 0, "slums"),
          // Halfway lines at x = -30 and x = 30: the ward is tall and narrow.
          at("west", -60, 0, "residential"),
          at("east", 60, 0, "residential"),
        ],
      }),
    );
    const { span } = find(labels, "district:slums:0_0");
    if (!span) throw new Error("no span");
    const [a, b] = span;
    expect(a[0]).toBeLessThanOrEqual(b[0]);
    for (const [x, y] of span) {
      expect(Math.abs(x)).toBeLessThan(30);
      expect(Math.hypot(x, y)).toBeLessThan(120);
    }
    expect(Math.abs(b[1] - a[1])).toBeGreaterThan(150);
  });

  it("keeps a ward's name on its own side of the river", () => {
    // Bug: capitals spaced across the water.
    const course = {
      points: [
        [-500, 20],
        [500, 20],
      ] as Point[],
      halfWidth: [5, 5],
    };
    const water: WaterBody[] = [{ ...river(0, 5), course }];
    const labels = makeLabels(input({ water, wards: [ward("docks", 0, 0.5), ward("residential", 60, 0.5)] }));
    const { span } = find(labels, "district:docks:0_0");
    for (const [, y] of span ?? []) expect(y).toBeLessThan(20);
    expect(span).not.toBeNull();
  });
});

describe("labels of a generated town", () => {
  it("keeps a pinned landmark's name when the seed changes", () => {
    const named = (seed: number) =>
      ["a", "b", "c", "d"].map((pin, i) => {
        const at: Point = [i * 100, 0];
        const mark: Landmark = {
          id: `guildhall:${pin}`,
          kind: "guildhall",
          at,
          angle: 0,
          radius: 10,
          pin,
          stages: [{ born: 0, form: "guildhall", parts: [] }],
        };
        const labels = makeLabels(input({ seed: seed as Seed, landmarks: [mark] }));
        return labels.find((l) => l.ref === mark.id)?.texts[0].text;
      });
    expect(named(1)).toEqual(named(2));
  });

  const model = generateTown({
    seed: 7,
    strokes: [],
    pins: [],
    population: 2600,
    order: null,
    sprawl: 0.5,
    fortification: 0.8,
    greenery: 0.5,
    locks: [],
  });

  it("all name something in the model", () => {
    // Bug: a ref that is the label's own id, or one kind of feature left unresolvable.
    const found: Record<Label["kind"], string[]> = {
      town: ["town"],
      water: model.water.map((w) => w.id),
      street: model.roads.map((r) => r.way),
      landmark: model.landmarks.map((l) => l.id),
      district: [...model.wards, ...model.walls].map((w) => w.id),
      square: model.squares.map((s) => s.id),
    };
    expect(model.labels.filter((l) => !found[l.kind].includes(l.ref)).map((l) => l.id)).toEqual([]);
    expect(new Set(model.labels.map((l) => l.kind)).size).toBe(6);
  });

  it("gives district labels, and only those, a span that reads left to right", () => {
    // Bug: a district with nothing to space its capitals by, or another kind spaced out like one.
    for (const l of model.labels) {
      if (l.kind !== "district") expect(l.span).toBeNull();
      else expect(l.span && l.span[0][0] <= l.span[1][0], l.id).toBe(true);
    }
    expect(model.labels.some((l) => l.id === "district:belt:1")).toBe(true);
  });
});
