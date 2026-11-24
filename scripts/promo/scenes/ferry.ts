/**
 * "Boarding the toast ferry": one of the eight nooks of 24 Nov 2026 (#1276). A placeholder until the scene is built: only its plate.
 */
import type { ReelScene } from "./reel.ts";

export const ferry: ReelScene = {
  id: "ferry",
  title: "Boarding the toast ferry",
  size: { width: 1080, height: 1920 },
  loop: 30,
  duration: 15,
  camera: { drift: 0.004, push: 0.01 },
  seed: 1276,
  stack: [{ kind: "layer", id: "plate", src: "ferry-plate.png", depth: 1, anchor: { x: 0.5, y: 0.5 }, at: { x: 540, y: 960 }, width: 2880 }],
  grade: { tint: { color: [200, 180, 160], amount: 0 }, vignette: 0.3 },
};
