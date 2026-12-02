/** "The crossing", the tenth episode of The Crossing (1 Dec 2026): the marsh at last light, a bell behind you, and what Crumble says of it. */
import type { ReelScene } from "./reel.ts";
import { FERRY_TUNE, FRAME, TALL, sound, spoken, stage } from "./stage.ts";

// Longer than the Reel, so the water is still coming as it ends.
const LOOP = 36;
const PUSH = 0.45;
const { on, drawn } = stage({ k: 1.45, push: PUSH, loop: LOOP });
/** The waterline at the foot of the hills, in the plate's pixels. */
const HORIZON = 430;
/** Where the plate sits: moved a little so the sun stands right of Crumble, above the lines. */
const VIEW = { x: 40, y: -140 };
/** Water: pinned at the horizon, where a ripple is nothing, and rippling more the nearer it comes. */
const WATER = { anchor: { x: 0.5, y: HORIZON / TALL.height }, width: drawn, motions: [{ kind: "billow", amount: 9, period: 3, waves: 14 }] } as const;
const at = (x: number, y: number) => ({ x: on(x, y).x + VIEW.x, y: on(x, y).y + VIEW.y });
/** The horizon under the sun: everything on the water opens out from here as the raft goes forward. */
const AHEAD = at(544, HORIZON);
const onward = { x: AHEAD.x - FRAME.width / 2, y: AHEAD.y - FRAME.height / 2 };
/** From the horizon, in frame pixels. */
const past = (dx: number, dy: number) => ({ x: AHEAD.x + dx, y: AHEAD.y + dy });
const RIDE = { kind: "bob", dy: 7, period: 4 } as const;
/** Depth 0: the raft and its ferryman keep their place in the frame, and the marsh comes to them. */
const ABOARD = 0;
const RAFT = { x: 540, y: 1809 };
const SIZE = 1.46;
const FEET = { x: 675, y: 1682 };

export const crossing10: ReelScene = {
  id: "crossing-10",
  title: "The crossing",
  size: FRAME,
  loop: LOOP,
  duration: 14.5,
  // The push scales the marsh about the frame's centre, so the path carries the horizon back to its own place.
  camera: { drift: 0.003, push: PUSH, path: [{ at: 0, x: 0, y: 0 }, { at: LOOP / 2, x: PUSH * onward.x, y: PUSH * onward.y }] },
  seed: 1276,
  story: [
    { text: "The bell rings once behind you.", at: [0.2, 3.8] },
    { text: "They ring it every time someone goes.", at: [4.1, 7.0] },
    { text: "So that whoever is left knows the count.", at: [7.2, 10.6] },
  ],
  caption: "Do you look back?",
  captionAt: [11.0, 14.5],
  coverAt: 9,
  stack: [
    // The sky keeps still, as a sky does: only the water comes nearer.
    { kind: "layer", id: "plate", src: "crs10-plate.png", depth: 0, anchor: { x: 0.5, y: 0.5 }, at: at(512, 768), width: drawn },
    { kind: "light", at: at(232, 372), depth: 0, radius: 150, color: [255, 220, 150], intensity: 0.35 },
    { kind: "layer", id: "water-far", src: "crs10-water-far.png", depth: 1, at: at(512, HORIZON), ...WATER, motions: [...WATER.motions] },
    // The same water, nearer: it comes faster the closer it is, as water under a raft does.
    { kind: "layer", id: "water-mid", src: "crs10-water-mid.png", depth: 1.7, at: at(512, HORIZON), ...WATER, motions: [...WATER.motions] },
    { kind: "layer", id: "water-near", src: "crs10-water-near.png", depth: 2.8, at: at(512, HORIZON), ...WATER, motions: [...WATER.motions] },
    // Glints drifting over it, as the maps' water has.
    { kind: "layer", id: "glints", src: "crs10-glints.png", depth: 2, blend: "screen", opacity: 0.55, anchor: WATER.anchor, at: at(512, HORIZON), width: drawn, motions: [{ kind: "drift", dx: 34, dy: 9, period: 5 }] },
    { kind: "layer", id: "glints-back", src: "crs10-glints.png", depth: 1.5, blend: "screen", opacity: 0.4, anchor: WATER.anchor, at: at(512, HORIZON), width: drawn, motions: [{ kind: "drift", dx: 26, dy: 7, period: 4, phase: 0.5 }] },
    { kind: "layer", id: "island", src: "crs10-island-soft.png", depth: 9, anchor: { x: 0.5, y: 640 / 1024 }, at: past(-125, 105), width: 170, motions: [{ kind: "bob", dy: 1, period: 4 }] },
    { kind: "layer", id: "raft", src: "crs10-raft-left.png", depth: ABOARD, anchor: { x: 0.5, y: 0.6 }, at: RAFT, width: 830 * SIZE, motions: [RIDE] },
    // He stands on the middle slice, between its ropes, at the edge: the pole goes down beside the raft.
    { kind: "layer", id: "dip", src: "crs10-dip.png", depth: ABOARD, anchor: { x: 0.5, y: 0.5 }, at: { x: FEET.x + 247, y: FEET.y - 20 }, width: 250, blend: "screen", motions: [{ kind: "drift", dx: 5, dy: 2, period: 3 }] },
    { kind: "layer", id: "crumble", src: "crs10-crumble-poling.png", depth: ABOARD, anchor: { x: 218 / 512, y: 1500 / 1536 }, at: FEET, width: 1024 * (520 / 1512) * SIZE, shadow: { rx: 105, ry: 14, opacity: 0.4 }, motions: [RIDE] },
  ],
  grade: { tint: { color: [255, 180, 130], amount: 0.06 }, vignette: 0.3 },
  sound: {
    ambience: [
      FERRY_TUNE(75, 14.5),
      { src: sound("foley/sfx-100-v2-pack--sfx100v2-loop-water-02.ogg"), gain: 0.07 },
      { src: "https://cdn.dungeongrimoire.com/sounds/fc8ae595-641f-4127-87ad-03588f3710d1/d425b427-43c1-4531-82d4-b739b50ba531.mp3", gain: 0.3, clip: [0, 5], at: 0.3 },
      ...spoken([
        { src: "crs10-line-1.wav", at: 1.4, lasts: 2.18 },
        { src: "crs10-line-2-up.wav", at: 4.4, lasts: 2.32 },
        { src: "crs10-line-3-up.wav", at: 7.4, lasts: 2.6 },
        { src: "crs10-line-4.wav", at: 11.4, lasts: 1.2 },
      ]),
    ],
  },
};
