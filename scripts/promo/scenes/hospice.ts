/**
 * "A house for the end of the leaf": one of the eight nooks of 24 Nov 2026 (#1276), Sothery. A round low room inside
 * a moored teapot: the view pans from the hearth and the long table to the round window onto the marmalade marsh,
 * where an old Brewling sits in his rocking chair with a cup. No moment: the scene is the slow pan, the rocking and
 * the steam. Briefed in ~/Desktop/art-955/scenes/briefs.json (the hospice-* files).
 */
import type { Point } from "../../../src/lib/bookNook/scene.ts";
import type { ReelScene } from "./reel.ts";

const FRAME = { width: 1080, height: 1920 };
const PLATE = { width: 1536, height: 1024 };
/** A wide plate drawn a little taller than the frame, so the drift and push never show its top or bottom edge. */
const PLATE_DRAWN = 3000;
const k = PLATE_DRAWN / PLATE.width;

/** A point on the plate, in the plate image's own pixels, as a point in the frame (before the camera moves it). */
const on = (x: number, y: number): Point => ({
  x: FRAME.width / 2 + (x - PLATE.width / 2) * k,
  y: FRAME.height / 2 + (y - PLATE.height / 2) * k,
});
/** The camera path's x that centres the view on plate column `x`. */
const look = (x: number) => (x - PLATE.width / 2) * k;

// Measured on the plate (25 Nov 2026), in its own pixels. The hearth's opening is at (90, 470); the round window
// spans x 850 to 1500, its sill runs along y 560 to 600 under it, and the floor before the window is clear from
// x 700 to 1300 and y 760 to 1000. The dining chairs stand about 350 pixels tall.
const HEARTH = { x: 90, y: 480 };
const WINDOW = { x: 1180, y: 330 };

// The Brewling's picture is 1024 x 1536; the rocking chair's runners touch the floor at one point, (517, 1526)
// (the lowest opaque row, x 438 to 597). The chair's back is 830 of its pixels tall, and at 0.42 that is 350
// plate pixels, the height of the dining chairs, which makes him a three-foot person.
const BREWLING = { scale: 0.42, contact: { x: 517, y: 1526 }, cup: { x: 690, y: 735 } };
/** Where the runners touch the floor, clear of the window's sill so his body leaves both sill cups showing. */
const FLOOR = { x: 945, y: 890 };
const pinned = (px: number, py: number): Point => ({
  x: FLOOR.x + (px - BREWLING.contact.x) * BREWLING.scale,
  y: FLOOR.y + (py - BREWLING.contact.y) * BREWLING.scale,
});

// The sill picture is a ledge as wide as its image (1536 pixels, drawn at 0.38 so its cups are as big as the table's),
// set along the plate's window sill with its front edge at plate y 640, and its right end at the plate's edge.
const SILL = { scale: 0.38, centre: 1215, front: 640 };
const sillAt = (px: number, py: number): Point => ({ x: SILL.centre + (px - 768) * SILL.scale, y: SILL.front + (py - 1000) * SILL.scale });
/** In the sill picture's pixels: the left cup's rim, the kettle's spout and the right cup's rim. */
const SILL_STEAM = [sillAt(410, 715), sillAt(600, 745), sillAt(1096, 705)];

/** The view rests on the hearth and the table, then crosses to the window and holds. */
const AT_HEARTH = look(330);
const AT_WINDOW = look(1075);

const steam = (at: Point, rise: number, opacity: number) => ({
  kind: "steam" as const,
  at: on(at.x, at.y),
  depth: 1,
  // A wisp is born every loop / count seconds and lives `life`, so a count of 80 keeps about 13 alive.
  count: 80,
  life: 5,
  rise,
  spread: 26,
  size: [9, 40] as [number, number],
  opacity,
  color: [255, 244, 230] as [number, number, number],
});

export const hospice: ReelScene = {
  id: "hospice",
  title: "A house for the end of the leaf",
  size: FRAME,
  loop: 30,
  // As long as the Narrator's last line needs, not a round fifteen.
  duration: 17,
  camera: {
    drift: 0.004,
    push: 0.01,
    // From the hearth to the round window by 8 s, and held there past the end of the Reel.
    path: [
      { at: 0, x: AT_HEARTH, y: 0 },
      { at: 0.8, x: AT_HEARTH, y: 0 },
      { at: 8, x: AT_WINDOW, y: 0 },
      { at: 22, x: AT_WINDOW, y: 0 },
    ],
  },
  seed: 1276,
  story: [
    { text: "Out on the marsh, great teapots are moored together.", at: [0.2, 4.4] },
    { text: "This one is a house for the end of the leaf.", at: [4.6, 7.6] },
    { text: "The old ones sit by the window, and watch the water.", at: [7.8, 11.3] },
  ],
  caption: "And there is always a cup poured for whoever comes next.",
  captionAt: [11.5, 17],
  coverAt: 13,
  stack: [
    { kind: "layer", id: "plate", src: "hospice-plate.png", depth: 1, anchor: { x: 0.5, y: 0.5 }, at: on(768, 512), width: PLATE_DRAWN },
    // Marmalade light from the window onto the floor, and the hearth's glow on the table.
    { kind: "light", at: on(WINDOW.x, WINDOW.y + 150), depth: 1, radius: 700, color: [255, 160, 70], intensity: 0.16 },
    { kind: "light", at: on(HEARTH.x + 40, HEARTH.y), depth: 1, radius: 650, color: [255, 150, 70], intensity: 0.22 },
    // Dust turning in the light that crosses the floor from the window.
    { kind: "motes", area: { ...on(820, 520), w: 520 * k, h: 400 * k }, depth: 1, count: 34, size: [1.4, 3.2], opacity: 0.4, color: [255, 214, 150] },
    // The kettle on the hearth, steaming (the plate's own, small and far).
    steam({ x: 110, y: 500 }, 280, 0.45),
    { kind: "layer", id: "sill", src: "hospice-sill.png", depth: 1, anchor: { x: 0.5, y: 1000 / 1024 }, at: on(SILL.centre, SILL.front), width: PLATE.width * SILL.scale * k },
    ...SILL_STEAM.map((p) => steam(p, 240, 0.8)),
    {
      kind: "layer",
      id: "brewling",
      src: "hospice-brewling.png",
      depth: 1,
      // Pinned where the runners touch the floor, so the rock does not lift him off it.
      anchor: { x: BREWLING.contact.x / 1024, y: BREWLING.contact.y / 1536 },
      at: on(FLOOR.x, FLOOR.y),
      width: 1024 * BREWLING.scale * k,
      shadow: { rx: 270, ry: 26, opacity: 0.5 },
      motions: [{ kind: "sway", angle: 3.2, period: 3 }],
    },
    // His cup, on the chair's rock with him: the steam rises from its rim.
    steam(pinned(BREWLING.cup.x, BREWLING.cup.y - 8), 280, 0.8),
    // The near table end, nearer than the room: it slides out of the view as the camera crosses to the window.
    {
      kind: "layer",
      id: "front",
      src: "hospice-front.png",
      depth: 1.3,
      anchor: { x: 0, y: 1 },
      // Its left edge a little past the first frame's left and its bottom on the frame's bottom, once the camera has
      // moved the layer by its depth (1.3 times the path, which at the start is the hearth's).
      at: { x: -60 + 1.3 * AT_HEARTH, y: FRAME.height },
      width: PLATE.width * 0.9,
    },
  ],
  grade: { tint: { color: [255, 190, 130], amount: 0.05 }, vignette: 0.32 },
  sound: {
    ambience: [
      // "Hospice Reach, clarinet I", the maintainer's piece for this place (on both Kind Country campaigns' Chapter 1
      // soundboard pages), from its first notes at 0.9 s.
      {
        src: "https://cdn.dungeongrimoire.com/sounds/fc8ae595-641f-4127-87ad-03588f3710d1/9841ee61-5f07-40e1-b827-c89f53eb38fe.mp3",
        gain: 0.13,
        clip: [0.9, 17.9],
        at: 0,
      },
      // The hearth, very low.
      { src: "https://cdn.dungeongrimoire.com/sounds/library/fire/fireplace-loop.ogg", gain: 0.06 },
      // The rocking chair creaks every time he leans back. His sway is 3 s a swing with no phase: he is fully
      // forward at 0.75 s and fully back at 2.25 s, every 3 s, so the creak plays across each roll back. Only the
      // creak's body is used (0.5 to 1.5 s of the file; before 0.5 s it is all but silent). A cup set down at 10.5 s
      // sounded like metal and was taken out (the maintainer, 25 Nov 2026).
      { src: "https://cdn.dungeongrimoire.com/sounds/library/foley/sfx-100-pack--door-01.ogg", gain: 0.22, clip: [0.5, 1.5], at: 1.25 },
      { src: "https://cdn.dungeongrimoire.com/sounds/library/foley/sfx-100-pack--door-01.ogg", gain: 0.22, clip: [0.5, 1.5], at: 4.25 },
      { src: "https://cdn.dungeongrimoire.com/sounds/library/foley/sfx-100-pack--door-01.ogg", gain: 0.22, clip: [0.5, 1.5], at: 7.25 },
      { src: "https://cdn.dungeongrimoire.com/sounds/library/foley/sfx-100-pack--door-01.ogg", gain: 0.22, clip: [0.5, 1.5], at: 10.25 },
      { src: "https://cdn.dungeongrimoire.com/sounds/library/foley/sfx-100-pack--door-01.ogg", gain: 0.22, clip: [0.5, 1.5], at: 13.25 },
      { src: "https://cdn.dungeongrimoire.com/sounds/library/foley/sfx-100-pack--door-01.ogg", gain: 0.22, clip: [0.5, 1.5], at: 15.9 },
      // The table's own Narrator, one block cut at nothing: his own pauses set the Reel's pace.
      { src: "hospice-told.wav", gain: 1, clip: [0, 14.96], at: 0.4 },
    ],
  },
};
