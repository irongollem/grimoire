/*
 * The whole land's ground as it is drawn: a node where the base has one, its height the one under that point once the
 * base is warped as its rivers and coast are (regionShape.ts), and held on land under a lake, which draws its own
 * shore. The sea's fill and the coast line are both read off this grid, so one cannot stray from the other.
 */
import { smoothAt } from "@/mapwright/lib/land/detailCoast";
import { nodeOf } from "@/mapwright/lib/land/nodes";
import { regionShape, smoothHeight } from "@/mapwright/lib/land/regionShape";
import type { LandGrid, LandModel } from "@/mapwright/public/land";

/** The finest warp octave the base's 2 km nodes can hold: its wavelength is two of them. */
const COARSEST_HELD = 12;

const made = new WeakMap<LandGrid, LandGrid>();

export function drawnGrid(model: LandModel): LandGrid {
  const base = model.grid;
  const held = made.get(base);
  if (held) return held;
  const shape = regionShape(model);
  const { cols, rows, step } = base;
  const size = cols * rows;
  const grid: LandGrid = {
    lod: base.lod,
    step,
    ix0: base.ix0,
    iy0: base.iy0,
    cols,
    rows,
    height: new Float32Array(size),
    ridge: new Float32Array(size),
    warmth: new Float32Array(size),
    wetness: new Float32Array(size),
    biome: new Uint8Array(size),
    cover: new Uint8Array(size),
    shore: new Float32Array(size),
    edge: new Float32Array(size),
    realm: new Int8Array(size),
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const x = (grid.ix0 + c) * step;
      const y = (grid.iy0 + r) * step;
      const [qx, qy] = shape.unwarp(x, y, COARSEST_HELD);
      grid.height[i] = smoothHeight(shape.dry, qx, qy);
      const at = nodeOf(base, qx, qy);
      grid.ridge[i] = smoothAt(base, base.ridge, qx, qy);
      grid.warmth[i] = smoothAt(base, base.warmth, qx, qy);
      grid.wetness[i] = smoothAt(base, base.wetness, qx, qy);
      grid.biome[i] = base.biome[at];
      grid.cover[i] = base.cover[at];
      grid.shore[i] = smoothAt(base, base.shore, qx, qy);
      grid.edge[i] = smoothAt(base, base.edge, qx, qy);
      grid.realm[i] = base.realm[at];
    }
  }
  made.set(base, grid);
  return grid;
}
