/**
 * "Do you trust that chest?": the first nook with a moment (#1276). A long dungeon hall, a lone chest in a shaft of
 * light at its end, and the camera walking slowly towards it while the read-aloud asks the question every table
 * knows. At 8.3 s the chest shudders and becomes a mimic. Classic D&D, not Sothery. Briefed in
 * ~/Desktop/art-955/scenes/briefs.json (the mimic-* files, 24 Nov 2026).
 */
import type { Point } from "../../../src/lib/bookNook/scene.ts";
import type { ReelScene } from "./reel.ts";

const FRAME = { width: 1080, height: 1920 };
const PLATE = { width: 1024, height: 1536 };
/** Drawn wider than the frame's height needs, so the walk down the hall and the drift never show an edge. */
const PLATE_DRAWN = 1350;
const k = PLATE_DRAWN / PLATE.width;

/** A point on the plate, in the plate image's own pixels, as a point in the frame (before the camera moves it). */
const on = (x: number, y: number): Point => ({
  x: FRAME.width / 2 + (x - PLATE.width / 2) * k,
  y: FRAME.height / 2 + (y - PLATE.height / 2) * k,
});

// Measured on the painted plate (25 Nov 2026), in its own pixels. The shaft of daylight lights the floor around
// (500, 1180), between x 380 and 620; the torch heads' tops are at (150, 512) and (884, 512).
const CHEST_FOOT = { x: 500, y: 1205 };
/** The chest stands about as wide as the lit patch: 230 plate pixels of chest, which is 0.81 of its picture. */
const CHEST_WIDTH = (230 / 0.812) * k;
const TORCHES = [
  { id: "flame-left", x: 150, y: 516 },
  { id: "flame-right", x: 884, y: 516 },
];
/** The flame is about 70 plate pixels tall (its painted body is 1200 of its image's pixels). */
const FLAME_SCALE = 70 / 1200;

/** The second the chest starts to shudder; it opens 0.7 s later. */
const BITE = 8.3;

export const mimic: ReelScene = {
  id: "mimic",
  title: "Do you trust that chest?",
  size: FRAME,
  // Twice the Reel, so the push in (which peaks at half the loop) grows the whole way through it.
  loop: 30,
  duration: 15,
  camera: {
    drift: 0.004,
    push: 0.45,
    // The walk down the hall: the view sinks towards the chest as it pushes in, so the chest stays on screen.
    path: [
      { at: 0, x: 0, y: 0 },
      { at: 15, x: 0, y: 300 },
    ],
  },
  seed: 1276,
  story: [
    { text: "At the end of the hall, a chest.", at: [0.2, 3.0] },
    { text: "No lock. No trap that you can see.", at: [3.2, 6.2] },
    { text: "Do you open it?", at: [6.4, 9.2] },
  ],
  caption: "Roll initiative.",
  captionAt: [10.2, 15],
  // The cover is the mimic: the finished piece first (docs/promo-videos.md, "The hook").
  coverAt: 11.5,
  stack: [
    { kind: "layer", id: "plate", src: "mimic-plate.png", depth: 1, anchor: { x: 0.5, y: 0.5 }, at: on(512, 768), width: PLATE_DRAWN },
    // Dust turning in the shaft of daylight.
    { kind: "motes", area: { ...on(410, 260), w: 200 * k, h: 900 * k }, depth: 1, count: 40, size: [1.4, 3.4], opacity: 0.45, color: [230, 226, 212] },
    {
      kind: "layer",
      id: "chest",
      src: "mimic-chest.png",
      depth: 1,
      anchor: { x: 0.5, y: 0.859 },
      at: on(CHEST_FOOT.x, CHEST_FOOT.y),
      width: CHEST_WIDTH,
      shadow: { rx: 150, ry: 22, opacity: 0.55 },
      moment: {
        change: { kind: "become", src: "mimic-chest-open.png", reveal: { kind: "fade" } },
        leadIn: 0.7,
        duration: 0.25,
        hold: 15,
        onTap: true,
        at: BITE,
      },
    },
    ...TORCHES.flatMap(({ id, x, y }) => [
      {
        kind: "layer" as const,
        id,
        src: "cell-flame.png",
        depth: 1,
        anchor: { x: 483 / 1024, y: 1270 / 1536 },
        at: on(x, y),
        width: 1024 * FLAME_SCALE * k,
        motions: [{ kind: "flicker" as const, amount: 0.12, speed: 2.6 }],
      },
      { kind: "light" as const, at: on(x, y - 30), depth: 1, radius: 700, color: [255, 170, 90] as [number, number, number], intensity: 0.18, follows: id },
    ]),
    // The near pillars, nearer than the hall: they slide apart and grow as the view walks in.
    { kind: "layer", id: "pillars", src: "mimic-pillars.png", depth: 1.25, anchor: { x: 0.5, y: 0.5 }, at: on(512, 768), width: PLATE_DRAWN },
  ],
  grade: { tint: { color: [210, 185, 160], amount: 0.05 }, vignette: 0.35 },
  sound: {
    ambience: [
      // CC0 dungeon room tone, a slow drip and the torches, from the soundboard library. Kept low: at 0.5 the room
      // tone covered the first bite (it rose 4 dB over it, and the maintainer heard the creak but not the bite).
      { src: "https://cdn.dungeongrimoire.com/sounds/library/dungeon/dungeon-ambience-loop.ogg", gain: 0.32 },
      { src: "https://cdn.dungeongrimoire.com/sounds/library/dungeon/water-drip-loop.ogg", gain: 0.22 },
      { src: "https://cdn.dungeongrimoire.com/sounds/library/fire/fireplace-loop.ogg", gain: 0.06 },
      // The lid creaks as the chest shudders; then the jaws snap and it roars (all CC0).
      { src: "https://cdn.dungeongrimoire.com/sounds/library/foley/sfx-100-pack--door-01.ogg", gain: 0.7, clip: [0, 0.9], at: BITE },
      { src: "https://cdn.dungeongrimoire.com/sounds/library/battle/melee-pack--animal-melee-sound.ogg", gain: 1.6, clip: [0, 0.6], at: BITE + 0.7 },
      { src: "https://cdn.dungeongrimoire.com/sounds/library/battle/rpg-sfx-pack--creature-roar-03.ogg", gain: 2.2, clip: [0, 1.2], at: BITE + 0.8 },
      // Battle music from the bite to the end: "The mammoth thunders forth", the maintainer's own track made with the
      // app's music generator, cut from its big hit at 23.85 s so the first beat lands on the snap.
      {
        src: "https://cdn.dungeongrimoire.com/sounds/fc8ae595-641f-4127-87ad-03588f3710d1/ai/b474356a-cf4c-4730-b233-04714fdde895.mp3",
        gain: 0.7,
        clip: [23.85, 29.85],
        at: BITE + 0.7,
      },
    ],
  },
};
