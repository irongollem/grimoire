/*
 * The town generator (#1456, story 3): recipe in, the whole history of the town out. It never reads
 * recipe.population, so a town at 90 souls and the same town at 20,000 are one model; the population only
 * picks the moment that is drawn (view.ts). Pure and serialisable both ways, so it can run in a worker.
 *
 * Everything spatial is worked out in raw time first; the clock ranks the houses once, near the end, and every
 * other date follows from that.
 */
import { arterials } from "@/mapwright/lib/town/arterials";
import { traceBlocks } from "@/mapwright/lib/town/blocks";
import { buildHouses } from "@/mapwright/lib/town/buildings";
import { rankClock } from "@/mapwright/lib/town/clock";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { gradeRoads } from "@/mapwright/lib/town/grading";
import { makeGround } from "@/mapwright/lib/town/ground";
import { claimLandmarks } from "@/mapwright/lib/town/landmarks";
import { lockSet } from "@/mapwright/lib/town/locks";
import { makeLabels } from "@/mapwright/lib/town/names";
import { makeOutskirts } from "@/mapwright/lib/town/outskirts";
import { tune } from "@/mapwright/lib/town/params";
import { makeFrame } from "@/mapwright/lib/town/site";
import type { Context, Ground, RawBuilding, RawLot, RawRoad, ToBorn } from "@/mapwright/lib/town/stageTypes";
import { growStreets } from "@/mapwright/lib/town/streets";
import { contourWalls, gateWalls } from "@/mapwright/lib/town/walls";
import { assignWards } from "@/mapwright/lib/town/wards";
import {
  NEVER,
  type Building,
  type Grid,
  type Lot,
  type TownModel,
  type TownRecipe,
  type Wall,
} from "@/mapwright/public/town";

/** How far round a lot the paint counts the ground as built on. */
const REACHED = 30;

export function generateTown(recipe: TownRecipe): TownModel {
  return townOnGround(recipe, makeGround(recipe));
}

/** The generator on ground already made: tests give it a flat one. */
export function townOnGround(recipe: TownRecipe, ground: Ground): TownModel {
  const tuning = tune(recipe);
  const frame = makeFrame({ recipe, ground, tuning });
  const claims = claimLandmarks({ recipe, ground, frame });
  const walls = contourWalls({ seed: recipe.seed, tuning, ground, frame });
  const locks = lockSet(recipe.locks);
  const context: Context = { recipe, tuning, ground, frame, claims, walls, locks };

  const great = arterials(context);
  const streets = growStreets({ ctx: context, arterials: great.roads });
  const gated = gateWalls({ corridors: walls, roads: streets.roads, pins: recipe.pins });
  const houses = buildHouses({ ctx: context, roads: streets.roads });

  const clock = rankClock(
    houses.buildings.map((b) => ({ id: b.id, raw: b.born })),
    locks.buildings.map((b) => b.born),
  );
  const { toBorn } = clock;
  const { lots: newLots, buildings: newBuildings } = dated(houses.lots, houses.buildings, clock.bornOf, toBorn);
  const allLots = [...locks.lots, ...newLots];
  const buildings = [...locks.buildings, ...newBuildings];

  const roads = gradeRoads({ roads: streets.roads, toBorn, frame });
  const landmarks = claims.landmarks.map((mark) => ({
    ...mark,
    stages: mark.stages.map((s) => {
      const born = toBorn(s.born);
      return { ...s, born, parts: s.parts.map((part) => ({ ...part, born })) };
    }),
  }));
  const squares = [{ ...claims.square, stages: claims.square.stages.map((s) => ({ ...s, born: toBorn(s.born) })) }];
  const bridges = great.bridges.map((bridge) => ({
    ...bridge,
    stages: bridge.stages.map((s) => ({ ...s, born: toBorn(s.born) })),
  }));
  const townWalls: Wall[] = gated.map((wall) => ({ ...wall, id: `w${wall.ring}` }));

  const { wards, lots, blocks } = assignWards({
    seed: recipe.seed,
    frame,
    ground,
    landmarks,
    walls: townWalls,
    lots: allLots,
    blocks: traceBlocks(roads),
    lockRings: locks.rings,
  });

  const outskirts = makeOutskirts({
    seed: recipe.seed,
    tuning,
    ground,
    frame,
    claims,
    roads: streets.roads,
    buildings: houses.buildings,
    lots: houses.lots,
    toBorn,
  });

  const labels = makeLabels({
    seed: recipe.seed,
    siteName: recipe.site?.name,
    riverName: recipe.site?.rivers?.[0]?.name,
    overrides: recipe.names,
    centre: frame.centre,
    crossing: frame.crossing,
    roads,
    stems: stemsOf(streets.roads),
    landmarks,
    squares,
    walls: townWalls,
    wards,
    water: ground.water,
  });

  return {
    metresPerUnit: 1,
    bounds: ground.bounds,
    centre: frame.centre,
    crossing: frame.crossing,
    dwellingBorn: clock.dwellingBorn,
    capacity: clock.capacity,
    roads,
    bridges,
    blocks,
    lots,
    buildings,
    landmarks,
    squares,
    walls: townWalls,
    wards,
    water: ground.water,
    outskirts,
    ground: { reach: reachGrid(ground.heightGrid, lots), height: ground.heightGrid, cover: ground.coverGrid },
    labels,
    notes: [...claims.notes, ...great.notes, ...streets.notes],
  };
}

/** Houses and their lots on the born clock. A house the town never grows big enough for is left out. */
function dated(
  lots: readonly RawLot[],
  buildings: readonly RawBuilding[],
  bornOf: ReadonlyMap<string, number>,
  toBorn: ToBorn,
): { lots: Lot[]; buildings: Building[] } {
  const bornOfLot = new Map<string, number>();
  const builtBuildings: Building[] = [];
  for (const building of buildings) {
    const born = bornOf.get(building.id) ?? NEVER;
    if (born >= NEVER) continue;
    bornOfLot.set(building.lot, born);
    builtBuildings.push({
      ...building,
      born,
      // A wing comes after its house, never before it.
      parts: building.parts.map((part, i) => ({ ...part, born: i === 0 ? born : Math.max(born, toBorn(part.born)) })),
    });
  }
  const builtLots: Lot[] = [];
  for (const lot of lots) {
    const born = bornOfLot.get(lot.id);
    if (born === undefined) continue;
    // A garden comes with its house: its own raw delay would put it several houses later on the born clock.
    const garden = lot.garden && { ring: lot.garden.ring, born };
    builtLots.push({ ...lot, born, garden });
  }
  return { lots: builtLots, buildings: builtBuildings };
}

function stemsOf(roads: readonly RawRoad[]): Map<string, string | null> {
  const stems = new Map<string, string | null>();
  for (const road of roads) {
    if (stems.get(road.way) == null) stems.set(road.way, road.stem);
  }
  return stems;
}

function reachGrid(like: Grid, lots: readonly Lot[]): Grid {
  const { x0, y0, step, cols, rows } = like;
  const values: number[] = Array.from({ length: cols * rows }, () => NEVER);
  const reach = Math.ceil(REACHED / step);
  for (const lot of lots) {
    const [x, y] = ringCentroid(lot.ring);
    const column = Math.round((x - x0) / step);
    const row = Math.round((y - y0) / step);
    for (let r = Math.max(0, row - reach); r <= Math.min(rows - 1, row + reach); r++) {
      for (let c = Math.max(0, column - reach); c <= Math.min(cols - 1, column + reach); c++) {
        const dx = x0 + c * step - x;
        const dy = y0 + r * step - y;
        if (dx * dx + dy * dy > REACHED * REACHED) continue;
        values[r * cols + c] = Math.min(values[r * cols + c], lot.born);
      }
    }
  }
  return { x0, y0, step, cols, rows, values };
}
