import { describe, expect, it } from "vitest";
import { MAX_SOULS, MIN_SOULS } from "@/mapwright/lib/town/params";
import {
  DEFAULT_STATE,
  parseDevQuery,
  serialiseDevQuery,
  type DevState,
} from "@/mapwright/views/devQuery";

describe("the dev page's address", () => {
  it("reads back everything it writes", () => {
    // Bug: a control that writes a parameter the parser ignores or spells differently.
    const state: DevState = {
      ...DEFAULT_STATE,
      seed: 0,
      pop: 90,
      order: 0,
      sprawl: 0,
      fort: 1,
      green: 0.25,
      hand: "monk",
      paint: "ink",
      culture: "dwarven",
      decline: "ruined",
      light: "night",
      season: "winter",
      water: "lava",
      units: "metres",
      ratio: 2,
      labels: false,
      furniture: false,
      bare: true,
      grid: "sizes",
      view: { cx: -40, cy: 12.5, width: 900 },
    };
    expect(parseDevQuery(serialiseDevQuery(state))).toEqual(state);
    expect(serialiseDevQuery(DEFAULT_STATE)).toEqual({});
  });

  it("falls back to the default for a value it cannot read", () => {
    // Bug: NaN, a negative seed or an unknown hand reaching the generator or the renderer.
    const bad = {
      seed: "-4",
      pop: "lots",
      order: "crooked",
      sprawl: "",
      fort: null,
      hand: "scribe",
      paint: "oil",
      culture: "orcish",
      decline: "gone",
      light: "twilight",
      season: "monsoon",
      water: "mud",
      units: "cubits",
      ratio: "0",
      labels: "yes",
      grid: "paints",
    };
    expect(parseDevQuery(bad)).toEqual(DEFAULT_STATE);
  });

  it("keeps the population within what a town can hold", () => {
    // Bug: a hand-typed address asking for a town below the founding or past the cap.
    expect(parseDevQuery({ pop: "1" }).pop).toBe(MIN_SOULS);
    expect(parseDevQuery({ pop: "9999999" }).pop).toBe(MAX_SOULS);
  });

  it("takes order=auto as the generator's choice", () => {
    // Bug: "auto" read as a number, which would rule every street by 0.
    expect(parseDevQuery({ order: "auto" }).order).toBeNull();
    expect(parseDevQuery({ order: "0" }).order).toBe(0);
  });
});

describe("the framing in the address", () => {
  it("reads back a view and refuses a broken one", () => {
    // Bug: a half-typed view renders a sheet of zero or NaN width.
    const view = { cx: -40, cy: 12.5, width: 900 };
    expect(parseDevQuery(serialiseDevQuery({ ...DEFAULT_STATE, view })).view).toEqual(view);
    for (const broken of ["1,2", "1,2,0", "1,x,900", ""]) expect(parseDevQuery({ view: broken }).view).toBeNull();
  });
});

describe("the land's address", () => {
  const land: DevState = {
    ...DEFAULT_STATE,
    maker: "land",
    seed: 7,
    landmass: 0.2,
    broken: 0.9,
    climate: { north: 0.1, south: 0.8 },
    growth: 0.35,
    zoning: "filled",
    settled: 0.2,
    rugged: 0.8,
    wet: 0.1,
    wooded: 1,
    realms: 5,
    decline: "waning",
    cause: "frost",
    hand: "monk",
    paint: "ink",
    culture: "elven",
    light: "night",
    season: "autumn",
    water: "ice",
    units: "metres",
    ratio: 1,
    labels: false,
    furniture: false,
    bare: true,
    view: { cx: 12_000, cy: -9_000, width: 60_000 },
    strokes: [{ id: "s0", kind: "sea", radius: 30_000, paths: [[[0, 0], [10_000, 5_000]]] }],
    pins: [
      { id: "p0", kind: "capital", x: 1000, y: -2000 },
      { id: "p1", kind: "ruin", x: -50_000, y: 8000 },
    ],
  };

  it("reads back every land setting it writes", () => {
    // Bug: a land control that writes a parameter the parser ignores, so the bench drops it on reload.
    expect(parseDevQuery(serialiseDevQuery(land))).toEqual(land);
  });

  it("writes only what differs, and none of the town's settings", () => {
    // Bug: a land address carrying population, or a default land spelled out.
    expect(serialiseDevQuery({ ...DEFAULT_STATE, maker: "land" })).toEqual({ maker: "land" });
    const written = serialiseDevQuery({ ...land, pop: 90, grid: "hands" });
    for (const key of ["pop", "grid", "order"]) expect(written).not.toHaveProperty(key);
    expect(written).toMatchObject({ settled: "0.2", rugged: "0.8", wet: "0.1", wooded: "1", realms: "5", decline: "waning", cause: "frost" });
    // Bug: the town's address picking up the land's dials.
    expect(serialiseDevQuery({ ...DEFAULT_STATE, rugged: 0.9, realms: 5 })).toEqual({});
    expect(written.climate).toBe("0.1,0.8");
  });

  it("clamps the dials and rounds the realm count, and an unreadable one is the default", () => {
    // Bug: realms=9 or 2.6 reaching the generator, or a dial outside 0..1.
    const read = parseDevQuery({ maker: "land", settled: "3", rugged: "-1", wet: "x", realms: "9" });
    expect(read).toMatchObject({ settled: 1, rugged: 0, wet: 0.5, realms: 5 });
    expect(parseDevQuery({ realms: "2.6" }).realms).toBe(3);
    expect(parseDevQuery({ realms: "0" }).realms).toBe(1);
  });

  it("leaves a town's address as it was", () => {
    // Bug: the land's settings leaking into a town's address, or the town's digests moving.
    const town: DevState = { ...DEFAULT_STATE, pop: 90, hand: "monk", growth: 0.3, zoning: "off", landmass: 0.1 };
    expect(serialiseDevQuery(town)).toEqual({ pop: "90", hand: "monk" });
    expect(parseDevQuery({ pop: "90", hand: "monk" })).toEqual({ ...DEFAULT_STATE, pop: 90, hand: "monk" });
  });

  it("names a climate preset and reads either spelling", () => {
    // Bug: a preset written as numbers nobody can read, or a name that stops reading.
    for (const name of ["coldNorth", "hotSouth", "wholeWorld"] as const) {
      const state = parseDevQuery({ maker: "land", climate: name });
      expect(serialiseDevQuery(state).climate).toBe(name);
    }
    expect(parseDevQuery({ climate: "0.07,0.47" }).climate).toEqual({ north: 0.07, south: 0.47 });
    expect(serialiseDevQuery({ ...DEFAULT_STATE, maker: "land", climate: { north: 0.07, south: 0.47 } }).climate).toBe("coldNorth");
  });

  it("falls back or clamps for a land value it cannot use", () => {
    // Bug: growth 9 or NaN reaching the generator, or a zoning nobody drew.
    const state = parseDevQuery({ maker: "land", growth: "9", landmass: "-3", zoning: "x", climate: "NaN,0.5", broken: "lots" });
    expect(state).toMatchObject({ maker: "land", growth: 1, landmass: 0, zoning: "edges", broken: 0.5, climate: DEFAULT_STATE.climate });
    expect(parseDevQuery({ climate: "0.5" }).climate).toEqual(DEFAULT_STATE.climate);
    expect(parseDevQuery({ climate: "0.1,0.2,0.3" }).climate).toEqual(DEFAULT_STATE.climate);
    expect(parseDevQuery({ climate: "5,-5" }).climate).toEqual({ north: 1, south: 0 });
    expect(parseDevQuery({ maker: "moon" }).maker).toBe("town");
  });

  it("drops a stroke or a pin the land recipe would refuse", () => {
    // Bug: a hand-typed stroke of NaN points or a pin of an unknown kind reaching the generator.
    const bad = JSON.stringify([
      { kind: "lava", radius: 10, paths: [[[0, 0]]] },
      { kind: "sea", radius: -4, paths: [[[0, 0]]] },
      { kind: "sea", radius: 10, paths: [[["x", 0]]] },
      { kind: "range", radius: 10, paths: [[[0, 0]]] },
    ]);
    const state = parseDevQuery({ strokes: bad, pins: "castle:1:2;capital:NaN:0;capital:3:4;ruin:5" });
    expect(state.strokes.map((stroke) => stroke.kind)).toEqual(["range"]);
    expect(state.pins).toMatchObject([{ kind: "capital", x: 3, y: 4 }]);
    expect(parseDevQuery({ strokes: "{not json", pins: "" })).toMatchObject({ strokes: [], pins: [] });
    expect(parseDevQuery({ strokes: '{"kind":"sea"}' }).strokes).toEqual([]);
  });
});

describe("a town's painted harm in the address", () => {
  const scars: DevState["scars"] = [{ id: "s0", kind: "burned", radius: 60, paths: [[[0, 0], [80, 40]]] }];

  it("reads back what it writes, on a town only (bug: the bench loses a burn on reload, or a land carries it)", () => {
    const written = serialiseDevQuery({ ...DEFAULT_STATE, scars });
    expect(parseDevQuery(written).scars).toEqual(scars);
    expect(serialiseDevQuery({ ...DEFAULT_STATE, maker: "land", scars })).toEqual({ maker: "land" });
  });

  it("drops what the town recipe would refuse (bug: a hand-typed scar of no radius reaching the ink)", () => {
    const bad = JSON.stringify([{ kind: "water", radius: 10, paths: [[[0, 0]]] }, { kind: "flooded", radius: -1, paths: [] }]);
    expect(parseDevQuery({ scars: bad }).scars).toEqual([]);
  });
});
