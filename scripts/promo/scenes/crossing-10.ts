/** "The crossing", the tenth episode of The Crossing (1 Dec 2026): the marsh at last light, a bell behind you, and what Crumble says of it. */
import type { ReelScene } from "./reel.ts";
import { FERRY_TUNE, FRAME, sound, spoken, stage } from "./stage.ts";

const LOOP = 30;
const PUSH = 0.1;
const { on, lookAt, drawn, k } = stage({ k: 1.35, push: PUSH, loop: LOOP });
const RIDE = { kind: "bob", dy: 7, period: 3.75 } as const;
const RAFT = { x: 500, y: 1390 };

export const crossing10: ReelScene = {
  id: "crossing-10",
  title: "The crossing",
  size: FRAME,
  loop: LOOP,
  duration: 14.5,
  camera: { drift: 0.004, push: PUSH, path: [lookAt(0, 440, 735), lookAt(3, 455, 760), lookAt(8, 500, 800), lookAt(22, 500, 800)] },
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
    { kind: "layer", id: "plate", src: "crs10-plate.png", depth: 1, anchor: { x: 0.5, y: 0.5 }, at: on(512, 768), width: drawn },
    { kind: "light", at: on(232, 372), depth: 1, radius: 150, color: [255, 220, 150], intensity: 0.35 },
    {
      kind: "layer",
      id: "island",
      src: "crs10-island-soft.png",
      depth: 1.05,
      anchor: { x: 0.5, y: 640 / 1024 },
      at: { x: 1500, y: on(0, 800).y },
      width: 620,
      motions: [{ kind: "bob", dy: 4, period: 5 }],
      moment: { change: { kind: "travel", points: [{ x: 0, y: 0 }, { x: -1000, y: 30 }, { x: -2100, y: 60 }] }, duration: 14, hold: 0.5, at: 1 },
    },
    { kind: "layer", id: "raft", src: "crs10-raft.png", depth: 1.1, anchor: { x: 0.5, y: 0.6 }, at: on(RAFT.x, RAFT.y), width: 830 * k, motions: [RIDE] },
    { kind: "layer", id: "crumble", src: "crs10-crumble.png", depth: 1.1, anchor: { x: 0.45, y: 1500 / 1536 }, at: on(RAFT.x - 20, RAFT.y - 60), width: 1024 * (520 / 1512) * k, shadow: { rx: 90, ry: 14, opacity: 0.4 }, motions: [RIDE] },
  ],
  grade: { tint: { color: [255, 180, 130], amount: 0.06 }, vignette: 0.3 },
  sound: {
    ambience: [
      FERRY_TUNE(75, 14.5),
      { src: sound("foley/sfx-100-v2-pack--sfx100v2-loop-water-02.ogg"), gain: 0.07 },
      { src: "https://cdn.dungeongrimoire.com/sounds/fc8ae595-641f-4127-87ad-03588f3710d1/d425b427-43c1-4531-82d4-b739b50ba531.mp3", gain: 0.3, clip: [0, 5], at: 0.3 },
      ...spoken([
        { src: "crs10-line-1.wav", at: 1.4, lasts: 2.18 },
        { src: "crs10-line-2.wav", at: 4.4, lasts: 2.32 },
        { src: "crs10-line-3.wav", at: 7.4, lasts: 2.6 },
        { src: "crs10-line-4.wav", at: 11.4, lasts: 1.2 },
      ]),
    ],
  },
};
