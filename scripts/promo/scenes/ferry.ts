/**
 * "Boarding the toast ferry": Crumble's dock at the edge of the Marmalade Marshes, from the prologue of Late in the
 * Kind Country (#1276). The view starts on the cottage's lit lantern, pans along the dock to the toast raft, and
 * pushes in on Crumble, who holds out his fare basket. The first three lines are the prologue's own read-aloud.
 * Kept out, as campaign secrets: the Other Ferryman, and that Crumble fades. Briefed in
 * ~/Desktop/art-955/scenes/briefs.json (the ferry-* files, 24 Nov 2026).
 */
import type { Point } from "../../../src/lib/bookNook/scene.ts";
import type { ReelScene } from "./reel.ts";

const FRAME = { width: 1080, height: 1920 };
/** The plate as briefed and painted: a wide marsh, so the portrait Reel can pan across it. */
const PLATE = { width: 1536, height: 1024 };
/** Drawn a little taller than the frame, so the drift never shows its top or bottom edge. */
const PLATE_DRAWN = 3000;
const k = PLATE_DRAWN / PLATE.width;

/** A point on the plate, in the plate image's own pixels, as a point in the frame (before the camera moves it). */
const on = (x: number, y: number): Point => ({
  x: FRAME.width / 2 + (x - PLATE.width / 2) * k,
  y: FRAME.height / 2 + (y - PLATE.height / 2) * k,
});
/** The camera path's x that centres the view on plate column `x`. */
const look = (x: number) => (x - PLATE.width / 2) * k;

// Measured on the painted plate (25 Nov 2026), in its own pixels. The porch lantern hangs at (275, 376); the dock's
// deck runs from x 400 to 1264 with its top at about y 600; under its right half the marmalade is open water.
const LANTERN = { x: 275, y: 376 };
/** Where Crumble stands: on the deck near its end, set back from its front edge (at y 604 he stood on the very lip). */
const CRUMBLE_FEET = { x: 1150, y: 590 };
/**
 * He is drawn about 120 plate pixels tall, larger than the dock's posts strictly allow (about 50), so he reads on a
 * phone: a storybook's scale, not a survey's. His picture is 1024 x 1536 and he fills 0.98 of its height.
 */
const CRUMBLE_WIDTH = (120 / (1.5 * 0.98)) * k;
/**
 * The raft is his, so it is moored right at his feet, along the dock's end, with its lantern post at the far end
 * (right) so the post never stands under him: its waterline, and about 280 plate pixels of toast.
 */
const RAFT_WATERLINE = { x: 1215, y: 702 };
const RAFT_WIDTH = (280 / 0.93) * k;

/** How far the camera pushes in at the loop's middle (the Reel's end): 2 is twice as close. */
const PUSH = 0.85;
const LOOP = 30;
/** The camera's scale at `t`, as `cameraAt` computes it. */
const scaleAt = (t: number) => 1 + PUSH * (0.5 - 0.5 * Math.cos((2 * Math.PI * t) / LOOP));
/**
 * A camera path point that centres plate point (x, y) at `t`. The path is a shift before the push scales the room,
 * so a strong push carries the view off to the side unless the shift grows with it: at 1.75 times, the first cut
 * left Crumble at the frame's right edge.
 */
const lookAt = (t: number, x: number, y: number) => ({ at: t, x: look(x) * scaleAt(t), y: (y - PLATE.height / 2) * k * scaleAt(t) });

/** When he holds out the basket. */
const OFFER = 12;

export const ferry: ReelScene = {
  id: "ferry",
  title: "Boarding the toast ferry",
  size: FRAME,
  // Twice the Reel, so the push in (which peaks at half the loop) grows the whole way through it.
  loop: LOOP,
  duration: 15,
  camera: {
    drift: 0.003,
    push: PUSH,
    // On the lantern, along the dock to the raft and Crumble, then a slow settle as the push brings him close.
    path: [
      lookAt(0, 330, 512),
      lookAt(2.8, 330, 512),
      lookAt(7.5, 1180, 540),
      lookAt(15, 1215, 545),
    ],
  },
  seed: 1276,
  story: [
    { text: "At the edge of the marsh, a cottage with a lantern lit on its porch.", at: [0.2, 3.4] },
    { text: "Beside it, a dock. At the dock, a raft made of three pieces of toast.", at: [3.6, 7.3] },
    { text: "And on the dock is a child.", at: [7.5, 10.3] },
  ],
  caption: "The fare is one small thing you no longer need.",
  captionAt: [10.5, 15],
  tagline: { text: "What would you give?", at: [13, 15] },
  coverAt: 13.5,
  stack: [
    { kind: "layer", id: "plate", src: "ferry-plate.png", depth: 1, anchor: { x: 0.5, y: 0.5 }, at: on(768, 512), width: PLATE_DRAWN },
    // The porch lantern's glass is painted lit; a soft glow round it makes it the first thing the eye finds.
    { kind: "light", at: on(LANTERN.x, LANTERN.y), depth: 1, radius: 380, color: [255, 190, 110], intensity: 0.28 },
    {
      kind: "layer",
      id: "raft",
      src: "ferry-raft.png",
      depth: 1,
      // The middle of the toast's waterline.
      anchor: { x: 0.5, y: 0.8 },
      at: on(RAFT_WATERLINE.x, RAFT_WATERLINE.y),
      width: RAFT_WIDTH,
      // Riding the slow swell, and a slight rock about its middle.
      motions: [
        { kind: "bob", dy: 5, period: 3.75 },
        { kind: "sway", angle: 0.8, period: 5, phase: 0.25 },
      ],
    },
    {
      kind: "layer",
      id: "crumble",
      src: "ferry-crumble.png",
      depth: 1,
      // Between his boots, on the deck.
      anchor: { x: 0.52, y: 0.985 },
      at: on(CRUMBLE_FEET.x, CRUMBLE_FEET.y),
      width: CRUMBLE_WIDTH,
      shadow: { rx: 34, ry: 6, opacity: 0.45 },
      // Breathing: a slow lean about his feet.
      motions: [{ kind: "sway", angle: 0.6, period: 3.75 }],
      moment: {
        change: { kind: "become", src: "ferry-crumble-offer.png", reveal: { kind: "fade" } },
        duration: 0.6,
        hold: 15,
        onTap: true,
        at: OFFER,
      },
    },
    // The near edge: the shelf of kept things and its reeds, nearer than the dock so they slide away as the view pans.
    // Drawn small and low: at the plate's own size the jars filled the first frames and hid the lantern. Placed so
    // the shelf sits in the bottom left of the opening view (its jars are about 0.3 across its picture).
    { kind: "layer", id: "front", src: "ferry-front.png", depth: 1.3, anchor: { x: 0.5, y: 1 }, at: { x: -330, y: 2010 }, width: 1800 },
  ],
  grade: { tint: { color: [255, 200, 150], amount: 0.05 }, vignette: 0.28 },
  sound: {
    ambience: [
      // The ferry's own tune: a folk lullaby made with Lyria 3.5 from a text prompt about this dock at dusk (25 Nov
      // 2026, the maintainer: "it could use a custom piece of music"). It begins on its first notes after under a
      // second of silence, so the Reel takes it from 0.9 s. It is also on both Kind Country campaigns' Chapter 1
      // soundboard pages and their "Stay a little longer" playlists, as "Boarding the toast ferry".
      { src: "https://cdn.dungeongrimoire.com/sounds/fc8ae595-641f-4127-87ad-03588f3710d1/ai/783c2f34-5ac8-4c79-b98f-0ebdfb74a949.mp3", gain: 0.55, clip: [0.9, 15.9], at: 0 },
      // A breath of evening air under it (CC0, the soundboard library).
      { src: "https://cdn.dungeongrimoire.com/sounds/library/wind/park-wind.ogg", gain: 0.06 },
      // A small bell as he holds out the basket.
      { src: "https://cdn.dungeongrimoire.com/sounds/library/foley/sfx-100-pack--bell-03.ogg", gain: 3.5, clip: [0, 1.8], at: OFFER },
    ],
  },
};
