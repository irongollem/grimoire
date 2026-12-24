// The live snapshot a publish writes beside the Drawing (epic #1073). Pure: the map, the pack runtimes and the
// dressing catalogue in, a JSON-able `MapLive` out. Players cannot read `dungeon_maps`, so whatever the battle map's
// live layer needs (water cells and their motion now, lights and vision later) is captured here, in the Drawing's
// own image-cell space (cell (0,0) = the image's top-left cell, the space the fog mask and tokens use). Doors carry
// their leaf art and hinge too, so the battle map can draw each at the state the DM sets in play.

import { groundContains, orderedGround } from "./groundRegions";
import { groundLoops } from "./groundLoops";
import type { CellKey, DungeonMap } from "@/types/dungeonMap.types";
import { MAP_LIVE_VERSION, type MapLive, type MapLiveDoor, type MapLiveDoorLeaf, type MapLiveWall, type MapLiveGroup, type MapLiveSprite, type MotionOverlay } from "@/types/mapLive.types";
import type { TilePackRuntime } from "@/cartographer/lib/packLoader";
import { dressingCentre, dressingDrawOrder, type DressingCatalog } from "@/cartographer/lib/dressing";
import { dressingSway, objectSway, phaseAt } from "@/cartographer/lib/sway";
import { gatherLightSources } from "@/cartographer/lib/drawLights";
import { doorLeafArt } from "@/cartographer/public/lib/doorLeaf";
import { collectOcclusion, latticeOcclusionSegment, toImageCell } from "@/cartographer/lib/mapOcclusion";
import { edgeSegOf, isLatticeKey } from "@/cartographer/lib/wallGraph";
import { cellKey } from "@/types/dungeonMap.types";
import type { WallSegment } from "@/lib/battlemap/walls";

/** All a snapshot reads of a map: the editor builds one from its live layers, with no saved row behind them. */
export type MapLiveSource = Pick<DungeonMap, "layers" | "darkness">;

function groupByPack(
  cells: Record<CellKey, { pack_id: string }>,
  originCellX: number,
  originCellY: number,
): Map<string, string[]> {
  const byPack = new Map<string, string[]>();
  for (const [key, cell] of Object.entries(cells) as [CellKey, { pack_id: string }][]) {
    const list = byPack.get(cell.pack_id);
    const imageKey = toImageCell(key, originCellX, originCellY);
    if (list) list.push(imageKey);
    else byPack.set(cell.pack_id, [imageKey]);
  }
  return byPack;
}

/**
 * Snapshot of a map for the live layer. A pack's painted water always makes a group (later stories read its cells
 * even when the pack declares no motion); outer mass is many cells and useless without overlays, so a pack with
 * none makes no `outer` group. `originCellX/Y` come from `computeBakedDimensions`, the same numbers the Drawing's
 * calibration stores.
 */
export function buildMapLive(
  map: MapLiveSource,
  runtimes: Map<string, TilePackRuntime>,
  dressing: DressingCatalog,
  originCellX: number,
  originCellY: number,
): MapLive {
  const groups: MapLiveGroup[] = [];
  const overlaysOf = (packId: string, key: "terrainWater" | "solidBlock"): MotionOverlay[] =>
    runtimes.get(packId)?.manifest.motion?.[key] ?? [];

  const regions = orderedGround(map.layers);
  const imageLoops = (loops: ReturnType<typeof groundLoops>) => loops.map((loop) => loop.map(([x, y]): [number, number] => [x - originCellX, y - originCellY]));
  const solidLoops: [number, number][][] = Object.keys(map.layers.solidBlock).map((key) => {
    const [x, y] = key.split(",").map(Number);
    return [[x - originCellX, y - originCellY], [x + 1 - originCellX, y - originCellY], [x + 1 - originCellX, y + 1 - originCellY], [x - originCellX, y + 1 - originCellY]];
  });
  regions.forEach(([, region], index) => {
    if (region.category !== "terrainWater") return;
    const cells = Object.entries(map.layers.terrain).filter(([key, ref]) => {
      const [x, y] = key.split(",").map(Number);
      return ref.pack_id === region.material.pack_id && groundContains(region, x + 0.5, y + 0.5);
    }).map(([key]) => toImageCell(key as CellKey, originCellX, originCellY));
    groups.push({ kind: "water", cells, overlays: overlaysOf(region.material.pack_id, "terrainWater"), clip: {
      outline: imageLoops(groundLoops(region)),
      occluded: [...regions.slice(index + 1).map(([, above]) => imageLoops(groundLoops(above))), ...solidLoops.map((loop) => [loop])],
    } });
  });
  for (const [packId, cells] of groupByPack(map.layers.solidBlock, originCellX, originCellY)) {
    const overlays = overlaysOf(packId, "solidBlock");
    if (overlays.length > 0) groups.push({ kind: "outer", cells, overlays });
  }

  const lights = gatherLightSources(map.layers, (packId) => runtimes.get(packId) ?? null, dressing, null).map(
    ({ x, y, light }) => ({
      x: x - originCellX,
      y: y - originCellY,
      color: light.color,
      bright: light.bright,
      dim: light.dim,
      ...(light.intensity !== undefined ? { intensity: light.intensity } : {}),
      ...(light.flicker !== undefined ? { flicker: light.flicker } : {}),
      ...(light.pulse !== undefined ? { pulse: light.pulse } : {}),
      phase: phaseAt(x - originCellX, y - originCellY),
    }),
  );

  const { walls, barriers, doors: doorSegments, solid } = collectOcclusion(map.layers, originCellX, originCellY);
  return {
    version: MAP_LIVE_VERSION,
    darkness: map.darkness,
    groups,
    lights,
    sprites: gatherSprites(map, runtimes, dressing, originCellX, originCellY),
    walls: walls.map(toMapLiveWall),
    barriers: barriers.map(toMapLiveWall),
    doors: gatherDoors(map, doorSegments, runtimes, originCellX, originCellY),
    solid,
  };
}

const toMapLiveWall = ({ id, a, b }: WallSegment): MapLiveWall => ({ id, a: [a[0], a[1]], b: [b[0], b[1]] });

/**
 * Each door's state with its leaf art, matched to its seg by edge key (the same keys `collectOcclusion` writes). The
 * leaf is chosen by the predicate the bake uses to leave it out (`doorLeafArt`), so a standing bake made with
 * `omitLive` plus these leaves shows every door exactly once.
 */
function gatherDoors(
  map: Pick<DungeonMap, "layers">,
  doors: (WallSegment & { open: boolean })[],
  runtimes: Map<string, TilePackRuntime>,
  originCellX: number,
  originCellY: number,
): MapLiveDoor[] {
  const leaves = new Map<string, MapLiveDoorLeaf | null>();
  for (const [key, wall] of Object.entries(map.layers.walls)) {
    // An angled door has no leaf the live layer can turn to its line, so the bake keeps drawing it.
    if (!isLatticeKey(key)) continue;
    leaves.set(latticeOcclusionSegment(key, originCellX, originCellY).id, doorLeafArt(edgeSegOf(wall), runtimes.get(wall.pack_id) ?? null));
  }
  return doors.map((door) => ({ ...toMapLiveWall(door), open: door.open, leaf: leaves.get(door.id) ?? null }));
}

/**
 * The things that sway, as sprites. Chosen by the same predicate the bake uses to leave them out (`objectSway`,
 * `dressingSway`), so a standing bake made with `omitLive` plus these sprites shows every prop exactly once.
 * Standing objects in row-major order (the order the bake paints them), then Dressing by z.
 */
function gatherSprites(
  map: Pick<DungeonMap, "layers">,
  runtimes: Map<string, TilePackRuntime>,
  dressing: DressingCatalog,
  originCellX: number,
  originCellY: number,
): MapLiveSprite[] {
  const sprites: MapLiveSprite[] = [];
  const cells = Object.keys(map.layers.object).map((key) => {
    const [xs, ys] = key.split(",");
    return { x: Number(xs), y: Number(ys) };
  });
  cells.sort((a, b) => a.y - b.y || a.x - b.x);
  for (const { x, y } of cells) {
    const obj = map.layers.object[cellKey(x, y)];
    if (!obj) continue;
    const art = objectSway(obj, runtimes.get(obj.pack_id) ?? null);
    if (!art) continue;
    const cx = x + 0.5 - originCellX;
    const cy = y + 0.5 - originCellY;
    sprites.push({ url: art.url, x: cx, y: cy, w: 1, h: 1, rotation: obj.rotation ?? 0, sway: { ...art.sway, phase: phaseAt(cx, cy) } });
  }
  for (const [, placement] of dressingDrawOrder(map.layers.dressing)) {
    const prop = dressing.get(placement.prop_id);
    const art = dressingSway(prop);
    if (!prop || !art) continue;
    const c = dressingCentre(placement, prop.footprint_w, prop.footprint_h);
    const cx = c.x - originCellX;
    const cy = c.y - originCellY;
    sprites.push({
      url: art.url,
      x: cx,
      y: cy,
      w: prop.footprint_w,
      h: prop.footprint_h,
      rotation: placement.rotation,
      sway: { ...art.sway, phase: phaseAt(cx, cy) },
    });
  }
  return sprites;
}
