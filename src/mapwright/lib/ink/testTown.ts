/*
 * A small hand-made town for the renderer's tests (#1456), centred on the origin. A crossroads: the High
 * Street (lane, then street) over Mill Lane, which crosses a river by a bridge to the south; eight houses, two
 * of them abutting; a wall with four gates; a temple that grows from a shrine; fields outside the wall.
 * Births run from 0 to 0.6, so a `t` of 0.3 shows part of it and 1 shows all.
 */
import { markFronted } from "@/mapwright/lib/town/served";
import { NEVER } from "@/mapwright/public/town";
import type { Building, Grid, Lot, Road, TownModel } from "@/mapwright/public/town";
import type { Point, Seed, View } from "@/mapwright/public/types";

export const TEST_SEED: Seed = 1456;
/** Frames the whole fixture on a 1600 x 1131 sheet. */
export const TEST_VIEW: View = { cx: 0, cy: 0, width: 420 };

function box(x0: number, y0: number, x1: number, y1: number): Point[] {
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
}

/** A house on the High Street: north of it when `side` is -1, south when 1. */
function house(n: number, x0: number, x1: number, side: -1 | 1, born: number): { lot: Lot; building: Building } {
  const id = `${n}`;
  const near = side * 7;
  const far = side * 17;
  const [y0, y1] = side < 0 ? [far, near] : [near, far];
  const mid = (y0 + y1) / 2;
  return {
    lot: {
      id: `lot${id}`,
      born,
      ring: box(x0, side < 0 ? -34 : 4, x1, side < 0 ? -4 : 34),
      frontage: [
        [x0, side * 4],
        [x1, side * 4],
      ],
      road: "r-high",
      block: null,
      ward: "w1",
      garden: side < 0 ? { ring: box(x0 + 1, -32, x1 - 1, -20), born: born + 0.05 } : null,
    },
    building: {
      id: `b${id}`,
      born,
      lot: `lot${id}`,
      use: "house",
      zone: "core",
      shade: (n % 5) / 5,
      parts: [
        {
          born,
          role: "house",
          ring: box(x0, y0, x1, y1),
          ridge: [
            [x0, mid],
            [x1, mid],
          ],
        },
      ],
    },
  };
}

function road(id: string, way: string, points: Point[], lane: number[], street: number[]): Road {
  return {
    id,
    way,
    kind: "arterial",
    points,
    since: [points.map(() => 0), lane, street, points.map(() => NEVER)],
  };
}

function grid(value: (x: number, y: number) => number): Grid {
  const x0 = -240;
  const y0 = -180;
  const step = 40;
  const cols = 13;
  const rows = 10;
  const values = Array.from({ length: cols * rows }, (_, i) =>
    value(x0 + (i % cols) * step, y0 + Math.floor(i / cols) * step),
  );
  return { x0, y0, step, cols, rows, values };
}

/** A fresh copy each call, so a test may change or freeze it. */
export function testTown(): TownModel {
  const houses = [
    house(1, -54, -42, -1, 0.05),
    // Shares its west wall with house 1.
    house(2, -42, -30, -1, 0.1),
    house(3, -24, -12, -1, 0.15),
    house(4, -54, -44, 1, 0.2),
    house(5, -34, -22, 1, 0.25),
    house(6, 14, 26, 1, 0.3),
    house(7, 40, 52, 1, 0.45),
    house(8, 64, 80, -1, 0.6),
  ];
  houses[5].building.parts.push({
    born: 0.4,
    role: "wing",
    ring: box(14, 17, 20, 25),
    ridge: [
      [17, 17],
      [17, 25],
    ],
  });
  houses[7].building.use = "farm";
  houses[7].building.zone = "farm";

  const high: Point[] = [
    [-180, 0],
    [-90, 0],
    [0, 0],
    [90, 0],
    [180, 0],
  ];
  const mill: Point[] = [
    [0, -140],
    [0, -70],
    [0, 0],
    [0, 70],
    [0, 86],
    [0, 104],
    [0, 150],
  ];
  const river: Point[] = [
    [-210, 100],
    [-100, 92],
    [0, 95],
    [100, 104],
    [210, 98],
  ];
  const halfWidth = [6, 7, 7, 8, 8];
  const templeAt: Point = [46, -36];

  const town: TownModel = {
    crags: [],
    hilly: false,
    metresPerUnit: 1,
    bounds: { x0: -240, y0: -180, x1: 240, y1: 180 },
    centre: [0, 0],
    crossing: [0, 95],
    dwellingBorn: houses.map((h) => h.building.born),
    capacity: 50,
    roads: [
      road("r-high", "high", high, [NEVER, 0.1, 0.1, 0.1, NEVER], [NEVER, 0.4, 0.4, 0.4, NEVER]),
      road("r-mill", "mill", mill, [0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2], mill.map(() => NEVER)),
    ],
    bridges: [
      {
        id: "br1",
        road: "r-mill",
        a: [0, 86],
        b: [0, 104],
        stages: [
          { born: 0, kind: "ford" },
          { born: 0.3, kind: "bridge" },
        ],
      },
    ],
    blocks: [],
    lots: houses.map((h) => h.lot),
    buildings: houses.map((h) => h.building),
    landmarks: [
      {
        id: "temple1",
        kind: "temple",
        at: templeAt,
        angle: 0,
        radius: 16,
        pin: null,
        stages: [
          {
            born: 0.1,
            form: "shrine",
            parts: [
              {
                born: 0.1,
                role: "nave",
                ring: box(38, -40, 54, -32),
                ridge: [
                  [38, -36],
                  [54, -36],
                ],
              },
            ],
          },
          {
            born: 0.45,
            form: "temple",
            parts: [
              {
                born: 0.45,
                role: "nave",
                ring: box(34, -43, 56, -29),
                ridge: [
                  [34, -36],
                  [56, -36],
                ],
              },
              {
                born: 0.45,
                role: "chancel",
                ring: [
                  [56, -43],
                  [62, -41],
                  [65, -36],
                  [62, -31],
                  [56, -29],
                ],
                ridge: [
                  [56, -43],
                  [56, -29],
                ],
              },
              {
                born: 0.45,
                role: "tower",
                ring: box(26, -40, 34, -32),
                ridge: [
                  [26, -36],
                  [34, -36],
                ],
              },
            ],
          },
        ],
      },
    ],
    squares: [{ id: "sq1", stages: [{ born: 0.2, kind: "market", ring: box(6, -28, 24, -6) }] }],
    walls: [
      {
        id: "wall0",
        born: 0.5,
        ring: 0,
        kind: "stone",
        runs: [
          [
            [-120, -6],
            [-120, -70],
            [-6, -70],
          ],
          [
            [6, -70],
            [120, -70],
            [120, -6],
          ],
          [
            [120, 6],
            [120, 70],
            [6, 70],
          ],
          [
            [-6, 70],
            [-120, 70],
            [-120, 6],
          ],
        ],
        gates: [
          { at: [-120, 0], angle: Math.PI / 2, road: "r-high", pin: null },
          { at: [0, -70], angle: 0, road: "r-mill", pin: null },
          { at: [120, 0], angle: Math.PI / 2, road: "r-high", pin: null },
          { at: [0, 70], angle: 0, road: "r-mill", pin: null },
        ],
        towers: [
          [-120, -70],
          [120, -70],
          [120, 70],
          [-120, 70],
        ],
      },
    ],
    wards: [{ id: "w1", born: 0, kind: "market", seed: [10, -20] }],
    water: [
      {
        id: "river1",
        kind: "river",
        source: "seed",
        course: { points: river, halfWidth },
        banks: [
          river.map(([x, y], i): Point => [x, y - halfWidth[i]]),
          river.map(([x, y], i): Point => [x, y + halfWidth[i]]),
        ],
        area: [
          [
            ...river.map(([x, y], i): Point => [x, y - halfWidth[i]]),
            ...river.map(([x, y], i): Point => [x, y + halfWidth[i]]).reverse(),
            [river[0][0], river[0][1] - halfWidth[0]],
          ],
        ],
      },
    ],
    outskirts: {
      fields: [
        {
          born: 0,
          gone: NEVER,
          shade: 0.4,
          ring: box(-198, -110, -136, -24),
          strips: [
            [
              [-177, -110],
              [-177, -24],
            ],
            [
              [-156, -110],
              [-156, -24],
            ],
          ],
        },
      ],
      hedges: [
        {
          born: 0,
          gone: NEVER,
          points: [
            [-198, -118],
            [-150, -122],
            [-130, -110],
          ],
        },
      ],
      // x, y, radius, born, gone, kind. A clump of three and one alone.
      trees: [150, -110, 4, 0, NEVER, 0, 157, -108, 4, 0, NEVER, 0, 153, -102, 3.5, 0, NEVER, 0, -60, 130, 3, 0, NEVER, 1],
      // x, y, foot x, foot y.
      relief: [168, -132, 172, -122, 180, -136, 185, -126, 192, -130, 196, -120],
    },
    ground: {
      reach: grid((x, y) => (Math.sqrt(x * x + y * y) < 160 ? Math.sqrt(x * x + y * y) / 250 : NEVER)),
      height: grid((x, y) => 4 + Math.max(0, x - 80) * 0.1 + Math.max(0, -y - 60) * 0.1),
      cover: grid((x, y) => (x > 120 && y < -80 ? 0.8 : 0)),
    },
    labels: [
      { id: "town", ref: "town", span: null, kind: "town", priority: 100, at: [0, 0], along: null, texts: [{ born: 0, text: "Ashford" }] },
      { id: "water:river1", ref: "river1", span: null, kind: "water", priority: 80, at: null, along: river, texts: [{ born: 0, text: "The Wend" }] },
      { id: "street:high", ref: "high", span: null, kind: "street", priority: 50, at: null, along: high, texts: [{ born: 0.1, text: "High Street" }] },
      {
        id: "landmark:temple1",
        ref: "temple1",
        span: null,
        kind: "landmark",
        priority: 70,
        at: templeAt,
        along: null,
        texts: [
          { born: 0.1, text: "Shrine of the Ford" },
          { born: 0.45, text: "Temple of the Ford" },
        ],
      },
      { id: "district:w1", ref: "wall0", span: null, kind: "district", priority: 40, at: [-70, 40], along: null, texts: [{ born: 0, text: "Market Side" }] },
      { id: "square:sq1", ref: "sq1", span: null, kind: "square", priority: 60, at: [15, -17], along: null, texts: [{ born: 0.2, text: "Corn Market" }] },
    ],
    notes: [],
  };
  // A street is drawn where houses front it (served.ts), so the fixture's houses must say which they front.
  markFronted(town);
  return town;
}
