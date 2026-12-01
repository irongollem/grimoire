/**
 * "Roll for perception", classic D&D (#1276). A camp at night, the fire burned low, and the view drifts up and in
 * towards the dark between the trees. Nothing is there until the last seconds, when pairs of eyes open in the dark one
 * after another. Painted in ~/Desktop/art-955/scenes/out (the watch-* files, 25 Nov 2026).
 */
import type { Layer, Point } from "../../../src/lib/bookNook/scene.ts";
import type { ReelScene } from "./reel.ts";

const FRAME = { width: 1080, height: 1920 };
const PLATE = { width: 1024, height: 1536 };
/** Drawn wide, so the camera can climb the wood without showing the plate's top or bottom edge. */
const PLATE_DRAWN = 1500;
const k = PLATE_DRAWN / PLATE.width;
const LOOP = 30;
const PUSH = 0.2;

/** A point on the plate, in the plate image's own pixels, as a point in the frame (before the camera moves it). */
export const onWood = (x: number, y: number): Point => ({
  x: FRAME.width / 2 + (x - PLATE.width / 2) * k,
  y: FRAME.height / 2 + (y - PLATE.height / 2) * k,
});
/** The camera's own scale at second `t`: the path is applied before the push scales the room, so aim it with this. */
const scaleAt = (t: number) => 1 + PUSH * (0.5 - 0.5 * Math.cos((2 * Math.PI * t) / LOOP));
/** A camera path point that centres the view on plate point (x, y) at second `t`. */
const lookAt = (t: number, x: number, y: number) => ({
  at: t,
  x: (x - PLATE.width / 2) * k * scaleAt(t),
  y: (y - PLATE.height / 2) * k * scaleAt(t),
});

// Measured with a grid on the painted plate (25 Nov 2026), in plate pixels: the dark gaps between the trunks run
// x 330..720, y 330..850 (trunks stand at about x 280, 440 and 760); the near trunks hug both edges.
/** The camp picture (1536x1024) is drawn this wide; its content (bedroll, ring, log) spans nearly all of it. */
const CAMP_DRAWN = 1300;
const kc = CAMP_DRAWN / 1536;
/** Where the camp picture's centre lands in the frame: its grass edge (y 1016 of 1024) at about frame y 1760. */
const CAMP_CENTRE = { x: FRAME.width / 2, y: 1760 - (1016 - 512) * kc };
/** A point on the camp picture, in its pixels, as a frame point. */
export const onCamp = (x: number, y: number): Point => ({ x: CAMP_CENTRE.x + (x - 768) * kc, y: CAMP_CENTRE.y + (y - 512) * kc });
/** The glowing coals of the fire ring are at about (756, 880) in the camp picture. */
const FIRE_BASE = { x: 756, y: 880 };
/** The flame picture's body is about 670 wide, its base at (505, 1100); the ring takes about 270 camp pixels of it. */
const FLAME_SCALE = 270 / 670;

/** Eyes: a pair's bounding box in its picture, so a pair can be sized in frame pixels and centred on its point. */
const EYES = {
  slit: { src: "watch-eyes.png", box: 521, centre: { x: 510 / 1024, y: 518 / 1024 } },
  round: { src: "watch-eyes-2.png", box: 433, centre: { x: 505 / 1024, y: 506 / 1024 } },
} as const;
export interface Pair {
  kind: keyof typeof EYES;
  /** The middle of the pair, on the plate. */
  x: number;
  y: number;
  /** Frame pixels across. */
  width: number;
  /** The second it opens. */
  at: number;
  /** Fainter for a pair deeper in the wood; 1 when absent. */
  opacity?: number;
}
const PAIRS: Pair[] = [
  { kind: "slit", x: 540, y: 520, width: 112, at: 11.0 },
  { kind: "round", x: 400, y: 610, width: 92, at: 11.8 },
  { kind: "round", x: 690, y: 470, width: 70, at: 12.4 },
  { kind: "slit", x: 460, y: 430, width: 62, at: 12.6 },
  { kind: "round", x: 600, y: 690, width: 120, at: 12.8 },
  { kind: "slit", x: 360, y: 710, width: 96, at: 12.9 },
  { kind: "slit", x: 560, y: 410, width: 56, at: 13.1 },
  { kind: "round", x: 470, y: 780, width: 104, at: 13.2 },
  { kind: "round", x: 650, y: 410, width: 58, at: 13.3 },
  { kind: "slit", x: 330, y: 450, width: 54, at: 13.4 },
];
/** The pairs were placed in the gaps by eye; this lowers them so they open in the screen's middle, under the lines, once the view has climbed. */
const DOWN = (y: number) => 500 + (y - 410) * 0.9;
/** Pairs of eyes that open one after another and stay open. */
export const eyesOf = (pairs: Pair[]): Layer[] =>
  pairs.map((p, i) => {
    const e = EYES[p.kind];
    return {
      kind: "layer",
      id: `eyes-${i + 1}`,
      src: e.src,
      depth: 1,
      anchor: e.centre,
      at: onWood(p.x, p.y),
      width: (1024 * p.width) / e.box,
      ...(p.opacity === undefined ? {} : { opacity: p.opacity }),
      moment: { change: { kind: "appear", reveal: { kind: "fade" } }, duration: 0.4, hold: 15, onTap: true, at: p.at },
    };
  });
const eyes = eyesOf(PAIRS.map((p) => ({ ...p, y: DOWN(p.y) })));

export const watch: ReelScene = {
  id: "watch",
  title: "Roll for perception",
  size: FRAME,
  loop: LOOP,
  duration: 15,
  camera: {
    drift: 0.004,
    push: PUSH,
    // From the camp, up and in towards the gaps between the trunks, there by 9 s.
    path: [lookAt(0, 512, 850), lookAt(1, 512, 850), lookAt(9, 520, 760), lookAt(22, 520, 760)],
  },
  seed: 1276,
  story: [
    { text: "The fire has burned low.", at: [0.2, 3.0] },
    { text: "Your watch is nearly over.", at: [3.2, 6.0] },
    { text: "Out in the trees, something is very still.", at: [6.2, 9.6] },
  ],
  caption: "Roll for perception.",
  captionAt: [9.8, 15],
  // All the eyes are open by here.
  coverAt: 14,
  stack: [
    { kind: "layer", id: "plate", src: "watch-plate.png", depth: 1, anchor: { x: 0.5, y: 0.5 }, at: onWood(512, 768), width: PLATE_DRAWN },
    ...eyes,
    // The three near trunks, nearer than the wood: they slide past as the view climbs.
    { kind: "layer", id: "trees", src: "watch-trees.png", depth: 1.15, anchor: { x: 0.5, y: 0.5 }, at: onWood(512, 768), width: PLATE_DRAWN },
    { kind: "layer", id: "camp", src: "watch-camp.png", depth: 1.22, anchor: { x: 0.5, y: 0.5 }, at: CAMP_CENTRE, width: CAMP_DRAWN },
    {
      kind: "layer",
      id: "fire",
      src: "watch-fire.png",
      depth: 1.22,
      anchor: { x: 505 / 1024, y: 1100 / 1536 },
      at: onCamp(FIRE_BASE.x, FIRE_BASE.y),
      width: 1024 * FLAME_SCALE * kc,
      motions: [{ kind: "flicker", amount: 0.16, speed: 2.8 }],
    },
    { kind: "light", at: onCamp(FIRE_BASE.x, FIRE_BASE.y - 60), depth: 1.22, radius: 900, color: [255, 150, 70], intensity: 0.28, follows: "fire" },
    // Embers lifting off the coals, and a thin smoke going up with them.
    {
      kind: "particles",
      style: "embers",
      area: { ...onCamp(FIRE_BASE.x - 120, FIRE_BASE.y - 400), w: 240 * kc, h: 400 * kc },
      depth: 1.22,
      count: 22,
      size: [1.4, 3.2],
      opacity: 0.8,
      color: [255, 170, 80],
    },
    {
      kind: "steam",
      at: onCamp(FIRE_BASE.x, FIRE_BASE.y - 150),
      depth: 1.22,
      count: 24,
      life: 6,
      rise: 420,
      spread: 70,
      size: [10, 46],
      opacity: 0.14,
      color: [150, 150, 160],
    },
  ],
  grade: { tint: { color: [170, 170, 210], amount: 0.07 }, vignette: 0.4 },
  sound: {
    ambience: [
      // The night insects, until the first eyes open: then they stop, all at once, the way a wood goes quiet when
      // something is watching (the caption's own tip). A breath and a howl from a creature pack were here first and
      // read as a cartoon moan (the maintainer, 25 Nov 2026).
      { src: "https://cdn.dungeongrimoire.com/sounds/library/night/cicadas-bed.ogg", gain: 0.35, clip: [0, 10.9], at: 0 },
      { src: "https://cdn.dungeongrimoire.com/sounds/library/fire/fireplace-loop.ogg", gain: 0.1 },
      // In the silence, one low growl from the trees as the rest of the eyes open.
      { src: "https://cdn.dungeongrimoire.com/sounds/library/battle/rpg-sfx-pack--creature-roar-01.ogg", gain: 1.4, clip: [0, 0.7], at: 13.2 },
    ],
  },
};
