/**
 * "You meet in a tavern": one of the eight nooks of 24 Nov 2026 (#1276). A placeholder until the scene is built: only its plate.
 */
import type { ReelScene } from "./reel.ts";

export const tavern: ReelScene = {
  id: "tavern",
  title: "You meet in a tavern",
  size: { width: 1080, height: 1920 },
  loop: 30,
  duration: 15,
  camera: { drift: 0.004, push: 0.01 },
  seed: 1276,
  stack: [{ kind: "layer", id: "plate", src: "tavern-plate.png", depth: 1, anchor: { x: 0.5, y: 0.5 }, at: { x: 540, y: 960 }, width: 2880 }],
  grade: { tint: { color: [200, 180, 160], amount: 0 }, vignette: 0.3 },
};
