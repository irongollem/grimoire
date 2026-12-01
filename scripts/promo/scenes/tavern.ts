/**
 * "You meet in a tavern", classic D&D (#1276). A slow pan from the hearth, along the long table, to the corner
 * where a hooded stranger has been waiting; as the last line arrives he lifts his head. The painted layers are in
 * ~/Desktop/art-955/scenes/out (the tavern-* files, 25 Nov 2026).
 */
import type { Point } from "../../../src/lib/bookNook/scene.ts";
import type { ReelScene } from "./reel.ts";

const FRAME = { width: 1080, height: 1920 };
/** A wide room, so the camera can pan across it in a portrait Reel. */
const PLATE = { width: 1536, height: 1024 };
/** Drawn as tall as the frame needs, with the push in and drift never showing an edge. */
const PLATE_DRAWN = 3300;
const k = PLATE_DRAWN / PLATE.width;

/** A point on the plate, in the plate image's own pixels, as a point in the frame (before the camera moves it). */
const on = (x: number, y: number): Point => ({
  x: FRAME.width / 2 + (x - PLATE.width / 2) * k,
  y: FRAME.height / 2 + (y - PLATE.height / 2) * k,
});
/** The camera path's x that centres the view on plate column `x`. */
const look = (x: number) => (x - PLATE.width / 2) * k;

// Measured on the painted plate with a grid (25 Nov 2026), in plate pixels. The corner's empty chair stands on the
// floor at x 1290..1390 with its feet at y 675; the round table's candle stub has its wick at (1453, 488); the
// hearth's opening is about x 10..270 with the logs' top at y 690; the bowls on the long table are at about
// (600, 590), (875, 570) and (1060, 565).
const CHAIR_FEET = { x: 1340, y: 690 };
const CANDLE_WICK = { x: 1453, y: 490 };
const HEARTH_FLOOR = { x: 130, y: 690 };
const BOWLS = [
  { x: 600, y: 585 },
  { x: 875, y: 565 },
  { x: 1060, y: 560 },
];
/** The flame picture is 1230 px wide with its base at (760, 763) of 1536x1024; the hearth takes about 250 plate pixels of it. */
const FIRE_SCALE = 250 / 1536;
/** The stranger is 1494 picture pixels from hood to boots; seated he stands about 340 plate pixels tall. */
const STRANGER_SCALE = 310 / 1536;
/** The cell torch's flame is about 1200 picture pixels tall; on a candle it is about 30 plate pixels. */
const CANDLE_FLAME_SCALE = 30 / 1200;

/** The second the last line arrives and the stranger lifts his head. */
const LOOK_UP = 11.1;
/** The camera rests on the stranger by here, plate column 1270 being as far right as the plate lets the view go. */
const AT_CORNER = look(1275);

export const tavern: ReelScene = {
  id: "tavern",
  title: "You meet in a tavern",
  size: FRAME,
  loop: 30,
  duration: 15,
  camera: {
    drift: 0.004,
    // Peaks at half the loop, so the view closes in on the stranger the whole way through the Reel.
    push: 0.07,
    path: [
      { at: 0, x: look(285), y: 0 },
      { at: 1, x: look(285), y: 0 },
      { at: 9, x: AT_CORNER, y: 0 },
      { at: 22, x: AT_CORNER, y: 0 },
    ],
  },
  seed: 1276,
  story: [
    { text: "You all meet in a tavern.", at: [0.2, 2.6] },
    { text: "The fire is warm, and the ale is cheap.", at: [2.8, 6.4] },
    { text: "There are seats enough for all of you.", at: [6.6, 9.0] },
  ],
  caption: "And the stranger in the corner has been waiting.",
  captionAt: [9.2, 15],
  // The stranger looking up is the payoff, so the cover is taken after it.
  coverAt: 13,
  stack: [
    { kind: "layer", id: "plate", src: "tavern-plate.png", depth: 1, anchor: { x: 0.5, y: 0.5 }, at: on(768, 512), width: PLATE_DRAWN },
    {
      kind: "layer",
      id: "fire",
      src: "tavern-fire.png",
      depth: 1,
      anchor: { x: 760 / 1536, y: 763 / 1024 },
      at: on(HEARTH_FLOOR.x, HEARTH_FLOOR.y),
      width: PLATE.width * FIRE_SCALE * k,
      motions: [{ kind: "flicker", amount: 0.1, speed: 2.4 }],
    },
    { kind: "light", at: on(HEARTH_FLOOR.x + 80, HEARTH_FLOOR.y - 120), depth: 1, radius: 1000, color: [255, 160, 70], intensity: 0.24, follows: "fire" },
    // The stub of candle on the corner table, lit.
    {
      kind: "layer",
      id: "candle",
      src: "cell-flame.png",
      depth: 1,
      anchor: { x: 483 / 1024, y: 1270 / 1536 },
      at: on(CANDLE_WICK.x, CANDLE_WICK.y),
      width: 1024 * CANDLE_FLAME_SCALE * k,
      motions: [{ kind: "flicker", amount: 0.14, speed: 3 }],
    },
    { kind: "light", at: on(CANDLE_WICK.x, CANDLE_WICK.y - 12), depth: 1, radius: 380, color: [255, 190, 110], intensity: 0.2, follows: "candle" },
    ...BOWLS.map((b) => ({
      kind: "steam" as const,
      at: on(b.x, b.y - 8),
      depth: 1,
      count: 20,
      life: 5,
      rise: 130,
      spread: 36,
      size: [6, 26] as [number, number],
      opacity: 0.3,
      color: [255, 236, 214] as [number, number, number],
    })),
    {
      kind: "layer",
      id: "stranger",
      src: "tavern-stranger.png",
      depth: 1,
      // On the floor between his boots; he brings his own chair, which covers the plate's empty one.
      anchor: { x: 0.5, y: 1500 / 1536 },
      at: on(CHAIR_FEET.x, CHAIR_FEET.y),
      width: 1024 * STRANGER_SCALE * k,
      shadow: { rx: 150, ry: 24, opacity: 0.55 },
      moment: {
        change: { kind: "become", src: "tavern-stranger-up.png", reveal: { kind: "fade" } },
        leadIn: 0,
        duration: 0.6,
        hold: 15,
        onTap: true,
        at: LOOK_UP,
      },
    },
    // The lantern hangs from the beam, a little nearer than the room; its chain goes up behind the front beam.
    {
      kind: "layer",
      id: "lantern",
      src: "tavern-lantern.png",
      depth: 1.15,
      anchor: { x: 513 / 1024, y: 0 },
      at: on(805, 130),
      width: 1024 * (250 / 1351) * k,
      motions: [{ kind: "sway", angle: 2.2, period: 5 }],
    },
    // The beam across the top and the post at the left edge, nearest of all: they slide past as the view pans. Drawn
    // wider than the plate so the beam still reaches the frame's right edge once the view has travelled.
    { kind: "layer", id: "front", src: "tavern-front.png", depth: 1.3, anchor: { x: 0.5, y: 0.5 }, at: { x: FRAME.width / 2 + 98, y: FRAME.height / 2 }, width: 4800 },
  ],
  grade: { tint: { color: [220, 180, 140], amount: 0.06 }, vignette: 0.35 },
  sound: {
    ambience: [
      { src: "https://cdn.dungeongrimoire.com/sounds/library/tavern/tavern-music-loop.ogg", gain: 0.13 },
      { src: "https://cdn.dungeongrimoire.com/sounds/library/fire/fireplace-loop.ogg", gain: 0.08 },
      { src: "https://cdn.dungeongrimoire.com/sounds/library/foley/sfx-100-pack--dishes-02.ogg", gain: 0.2, clip: [0, 0.8], at: 2.2 },
      { src: "https://cdn.dungeongrimoire.com/sounds/library/foley/sfx-100-pack--dishes-04.ogg", gain: 0.2, clip: [0, 0.8], at: 6.1 },
      // The chair creaks as he lifts his head, a good deal louder than the room.
      { src: "https://cdn.dungeongrimoire.com/sounds/library/foley/sfx-100-pack--door-01.ogg", gain: 0.45, clip: [0.4, 1.2], at: LOOK_UP },
      // Each phrase levelled to -14.5 LUFS: the raw takes ran from -16 to -25, and the creak was louder than the words.
      // The table's own Narrator (promo:speak; the maintainer's budget of 1 Dec 2026). His last line waits for the
      // chair's creak and the lifted head before "has been waiting".
      { src: "tavern-told-1.wav", gain: 1, clip: [0, 1.95], at: 0.3 },
      { src: "tavern-told-2.wav", gain: 1, clip: [0, 3.5], at: 2.8 },
      { src: "tavern-told-3.wav", gain: 1, clip: [0, 1.95], at: 6.6 },
      { src: "tavern-told-4.wav", gain: 1, clip: [0, 1.95], at: 9.2 },
      { src: "tavern-told-5.wav", gain: 1, clip: [0, 1.13], at: 12.0 },
    ],
  },
};
