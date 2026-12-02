/** "The path of biscuits", the second episode of The Crossing (1 Dec 2026): pick one up, and the next moves closer. */
import type { ReelScene } from "./reel.ts";
import { FERRY_TUNE, FRAME, sound, spoken, stage } from "./stage.ts";

const LOOP = 28;
const PUSH = 0.16;
const { on, lookAt, drawn, k } = stage({ k: 1.72, push: PUSH, loop: LOOP });
const PICK = 4.0;
const SLIDE = 7.2;
// Measured on the painted plate: the dent's middle is (502, 1132) and 262 wide; the stone beyond it, taken off this copy
// of the plate (`crs2-plate-cleared-2`, repainted so no odd patch is left where it was), lay at (532, 1005), 185 wide. The stone's picture is 1071 of its 1254 pixels wide.
const stone = { kind: "layer", src: "crs2-stone.png", depth: 1, anchor: { x: 621 / 1254, y: 690 / 1254 } } as const;

export const crossing2: ReelScene = {
  id: "crossing-2",
  title: "The path of biscuits",
  size: FRAME,
  loop: LOOP,
  duration: 13.5,
  camera: { drift: 0.004, push: PUSH, path: [lookAt(0, 512, 800), lookAt(3.2, 512, 930), lookAt(6, 512, 960), lookAt(20, 512, 960)] },
  seed: 1276,
  story: [
    { text: "The stones are cooled tea biscuits.", at: [0.2, 3.6] },
    { text: "Pick one up, and it is warm again.", at: [3.9, 6.6] },
    { text: "The next stone moves closer, to fill the gap.", at: [6.9, 10.4] },
  ],
  caption: "Do you take a bite?",
  captionAt: [10.7, 13.5],
  coverAt: 5.5,
  stack: [
    { kind: "layer", id: "plate", src: "crs2-plate-cleared-2.png", depth: 1, anchor: { x: 0.5, y: 0.5 }, at: on(512, 768), width: drawn },
    // The next one slides up to fill the gap it left.
    {
      ...stone,
      id: "next",
      at: on(532, 1006),
      // Small where it rests, as far stones are, and grows into the dent as it comes.
      width: ((172 * 1254) / 1071) * k,
      moment: { change: { kind: "travel", grow: 1.3, points: [{ x: 0, y: 0 }, { x: -18 * k, y: 58 * k }, { x: -30 * k, y: 122 * k }] }, duration: 2.0, hold: 20, at: SLIDE },
    },
    // The stone in the dent, until it is picked up.
    { ...stone, id: "picked", at: on(502, 1128), width: ((262 * 1254) / 1071) * k, moment: { change: { kind: "become", src: "blank-tall.png", reveal: { kind: "fade" } }, duration: 0.3, hold: 20, at: PICK } },
    {
      kind: "layer",
      id: "biscuit",
      src: "crs2-biscuit.png",
      depth: 1.12,
      anchor: { x: 620 / 1254, y: 760 / 1254 },
      at: on(700, 985),
      width: 270 * k,
      motions: [{ kind: "bob", dy: 7, period: 3.5 }],
      moment: { change: { kind: "appear", reveal: { kind: "fade" } }, duration: 0.5, hold: 20, onTap: true, at: PICK + 0.1 },
    },
  ],
  grade: { tint: { color: [255, 214, 180], amount: 0.06 }, vignette: 0.24 },
  sound: {
    ambience: [
      { src: sound("wind/park-wind.ogg"), gain: 0.1 },
      FERRY_TUNE(30, 13.5),
      { src: sound("foley/sfx-100-v2-pack--sfx100v2-stones-01.ogg"), gain: 0.35, clip: [0, 0.9], at: SLIDE + 0.3 },
      ...spoken([
        { src: "crs2-line-1.wav", at: 0.4, lasts: 3.04 },
        { src: "crs2-line-2.wav", at: 4.2, lasts: 2.1 },
        { src: "crs2-line-3.wav", at: 7.1, lasts: 3.16 },
        { src: "crs2-line-4.wav", at: 11.1, lasts: 0.97 },
      ]),
    ],
  },
};
