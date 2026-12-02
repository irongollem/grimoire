/**
 * "Ripe fruit", Sothery (#1276). The camera walks down a path of pale stones between fruit trees towards a gold-lit
 * hedge, the read-aloud tells what each tree bears, and a pale pear comes off its branch, drops and rolls onto the
 * path where the camera is heading. A gold teardrop fruit hangs among the near branches, glowing. Sothery has no
 * ordinary animals, so there are no birds and the sound has none. Painted in ~/Desktop/art-955/scenes/out (fruit-*).
 */
import type { Point } from "../../../src/lib/bookNook/scene.ts";
import type { ReelScene } from "./reel.ts";

const FRAME = { width: 1080, height: 1920 };
const PLATE = { width: 1024, height: 1536 };
const PLATE_DRAWN = 1350;
const k = PLATE_DRAWN / PLATE.width;
const LOOP = 30;
const PUSH = 0.3;

/** A point on the plate (or on the branches, which are painted to the same size), as a point in the frame. */
const on = (x: number, y: number): Point => ({
  x: FRAME.width / 2 + (x - PLATE.width / 2) * k,
  y: FRAME.height / 2 + (y - PLATE.height / 2) * k,
});
/** The camera's own scale at second `t`: the path is applied before the push scales the room, so aim it with this. */
const scaleAt = (t: number) => 1 + PUSH * (0.5 - 0.5 * Math.cos((2 * Math.PI * t) / LOOP));
const lookAt = (t: number, x: number, y: number) => ({
  at: t,
  x: (x - PLATE.width / 2) * k * scaleAt(t),
  y: (y - PLATE.height / 2) * k * scaleAt(t),
});

// Measured with a grid on the painted pictures (25 Nov 2026), in their own pixels. In the plate the path's far end
// is the gate at (730, 760); its big stones lie at y 1100 to 1400 around x 250..480 and the branch of the left tree
// ends in a leaf cluster at (150..350, 380..470). In the branches picture a bare stretch of branch crosses (520, 235),
// with clear space and a few leaves under it down to y 450, and the right-hand branch runs on through (700, 222).
/**
 * The pear hangs from the near branches, under the right-hand branch at (700, 222) in the branches picture, at their
 * depth and drawn in front of their leaves. Hung at depth 1 from the plate it either touched nothing (the
 * maintainer, 25 Nov 2026: "the top twig isn't touching the tree at first") or hid behind the near foliage.
 */
const PEAR_STEM = { x: 700, y: 222 };
/** The pear picture is 1024 square; its body runs y 195..917 below the stem at (500, 195). Hung it is 163 plate pixels tall. */
const PEAR_SCALE = 0.2;
/**
 * How far it falls, in the near layer's pixels: to the stones in the lower third, below the tagline (at a shorter
 * fall it landed under "Will you take a bite?"). The near layer is magnified by its depth, so the drop is measured
 * against the frame, not the plate.
 */
const PEAR_FALL = 880;
const TWIG_TOP = { x: 520, y: 235 };
/** The teardrop picture's twig starts at (556, 107); its fruit is about 500 picture pixels tall, 110 branch pixels as drawn. */
const TEARDROP_SCALE = 0.22;
const TEARDROP_CENTRE_BELOW = (891 - 107) * TEARDROP_SCALE;

const DROP = 11.5;

export const fruit: ReelScene = {
  id: "fruit",
  title: "Ripe fruit",
  size: FRAME,
  loop: LOOP,
  duration: 15,
  camera: {
    drift: 0.004,
    push: PUSH,
    // Down the path towards the gate: forward means up the plate, the path being straight ahead of the near stones.
    path: [lookAt(0, 512, 800), lookAt(1, 512, 800), lookAt(9, 470, 670), lookAt(22, 470, 670)],
  },
  seed: 1276,
  story: [
    { text: "Each tree here bears one kind of memory.", at: [0.2, 3.3] },
    { text: "The plums are sweet at the front and bitter at the back, the way an apology is.", at: [3.5, 7.8] },
    { text: "The apples taste of a kitchen no one is in.", at: [8.0, 11.3] },
  ],
  caption: "It looks ready.",
  captionAt: [11.5, 13.5],
  tagline: { text: "Will you take a bite?", at: [13.6, 15] },
  coverAt: 13.5,
  stack: [
    { kind: "layer", id: "plate", src: "fruit-plate.png", depth: 1, anchor: { x: 0.5, y: 0.5 }, at: on(512, 768), width: PLATE_DRAWN },
    // The laden branches, nearer than the path: they slide past and grow as the view walks in.
    { kind: "layer", id: "branches", src: "fruit-branches.png", depth: 1.3, anchor: { x: 0.5, y: 0.5 }, at: on(512, 768), width: PLATE_DRAWN },
    {
      kind: "layer",
      id: "teardrop",
      src: "fruit-teardrop.png",
      // Hangs among the branches, so it shares their depth or it would slide off them.
      depth: 1.3,
      anchor: { x: 556 / 1024, y: 107 / 1536 },
      at: on(TWIG_TOP.x, TWIG_TOP.y),
      width: 1024 * TEARDROP_SCALE * k,
      motions: [
        { kind: "sway", angle: 2.5, period: 6 },
        { kind: "flicker", amount: 0.025, speed: 0.5 },
      ],
    },
    // The glow breathes with it.
    { kind: "light", at: on(TWIG_TOP.x, TWIG_TOP.y + TEARDROP_CENTRE_BELOW), depth: 1.3, radius: 420, color: [255, 205, 110], intensity: 0.3, follows: "teardrop" },
    {
      kind: "layer",
      id: "pear",
      src: "fruit-pear.png",
      depth: 1.3,
      // Pinned at its stem, so it hangs from the branch and sways about it.
      anchor: { x: 500 / 1024, y: 195 / 1024 },
      at: on(PEAR_STEM.x, PEAR_STEM.y),
      width: 1024 * PEAR_SCALE * k,
      shadow: { rx: 60, ry: 10, opacity: 0.35, dy: (917 - 195) * PEAR_SCALE * k },
      motions: [{ kind: "sway", angle: 1.2, period: 5 }],
      moment: {
        // It falls straight down, bounces a little and rolls left along the stone into the middle of the view (it hangs
        // right of centre, and rolling right it came to rest half out of the frame).
        change: {
          kind: "travel",
          points: [
            { x: 0, y: 0 },
            { x: -4, y: PEAR_FALL * 0.9 },
            { x: -8, y: PEAR_FALL },
            { x: -40, y: PEAR_FALL - 18 },
            { x: -120, y: PEAR_FALL },
            { x: -230, y: PEAR_FALL + 6 },
          ],
        },
        leadIn: 0.4,
        duration: 1.4,
        hold: 15,
        onTap: true,
        at: DROP,
      },
    },
  ],
  grade: { tint: { color: [255, 205, 190], amount: 0.05 }, vignette: 0.3 },
  sound: {
    ambience: [
      // The orchard's own piece, made with Lyria 3.5 for the Mirror Orchard (25 Nov 2026; the long version is on both
      // Kind Country campaigns' Chapter 2 soundboard pages and "Stay a little longer" playlists, as "The Mirror
      // Orchard at evening"), from the phrase that starts after its pause at 13 s.
      { src: "https://cdn.dungeongrimoire.com/sounds/fc8ae595-641f-4127-87ad-03588f3710d1/ai/fd2caec0-6c1f-4a74-9f02-2aa0006ddd4e.mp3", gain: 0.5, clip: [13.6, 28.6], at: 0 },
      // Evening air under it.
      { src: "https://cdn.dungeongrimoire.com/sounds/library/wind/park-wind.ogg", gain: 0.03 },
      // The stem snaps as the pear lets go, at the end of its shake, and the pear lands on the stone with a soft thud.
      // Both are made from filtered noise for this scene: the library has no twig, and a door's creak stood in for
      // both at first, which read as a wooden door (the maintainer, 25 Nov 2026).
      { src: "orchard-twig-snap.wav", gain: 3, clip: [0, 0.35], at: DROP + 0.4 },
      { src: "orchard-pear-thud.wav", gain: 3, clip: [0, 0.45], at: DROP + 1.55 },
    ],
  },
};
