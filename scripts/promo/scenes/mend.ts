/**
 * "Mended with gold": one of the eight nooks of 24 Nov 2026 (#1276), Sothery. A pale porcelain room in the White
 * Quarter and a seated porcelain woman, the Bisque, in profile with one thin crack down her face. The camera eases
 * in from the window to her face, and at 7 s the crack fills with gold, running down from the temple. Briefed in
 * ~/Desktop/art-955/scenes/briefs.json (the mend-* files). `mend-bisque-gilded.png` is `mend-bisque.png` with its own
 * crack coloured gold in place (made 25 Nov 2026; `mend-bisque-gold.png` has its seam on a different path).
 */
import type { Point } from "../../../src/lib/bookNook/scene.ts";
import type { ReelScene } from "./reel.ts";

const FRAME = { width: 1080, height: 1920 };
const PLATE = { width: 1024, height: 1536 };
/** Drawn wider than the frame needs, so the push and the pan never show an edge. */
const PLATE_DRAWN = 1350;
const k = PLATE_DRAWN / PLATE.width;

/** A point on the plate, in the plate image's own pixels, as a point in the frame (before the camera moves it). */
const on = (x: number, y: number): Point => ({
  x: FRAME.width / 2 + (x - PLATE.width / 2) * k,
  y: FRAME.height / 2 + (y - PLATE.height / 2) * k,
});

/** The push is large (the face fills the frame), and the camera's path is moved before it scales the room. */
const PUSH = 1.6;
const LOOP = 30;
const scaleAt = (t: number) => 1 + PUSH * (0.5 - 0.5 * Math.cos((2 * Math.PI * t) / LOOP));
/** A path point that centres the view on plate point (x, y) at second `t`, allowing for the push at that second. */
const lookAt = (t: number, x: number, y: number) => ({
  at: t,
  x: (x - PLATE.width / 2) * k * scaleAt(t),
  y: (y - PLATE.height / 2) * k * scaleAt(t),
});

// Measured on the painted plate and the Bisque (25 Nov 2026). The arched window fills x 100 to 520 and y 110 to 800;
// the floor is clear from y 1000 down. The Bisque's picture is 1024 x 1536: her stool's feet and her hem touch the
// floor at about y 1500 (lowest opaque row 1517), and the crack runs from (568, 100) at her temple to (512, 280) at
// her jaw, so her face is about 270 of her pixels tall.
const BISQUE = { scale: 0.62, anchor: { x: 500, y: 1500 }, floor: { x: 600, y: 1380 } };
/** The gold seam's middle, in her pixels, for the glint. */
const GATE = { start: 7 };

export const mend: ReelScene = {
  id: "mend",
  title: "Mended with gold",
  size: FRAME,
  loop: LOOP,
  duration: 15,
  camera: {
    drift: 0.004,
    push: PUSH,
    // From the window across the room to her face, which is large by 7 s, and then a slow settle on it.
    path: [lookAt(0, 470, 720), lookAt(1, 470, 720), lookAt(7, 612, 585), lookAt(15, 612, 600)],
  },
  seed: 1276,
  story: [
    { text: "In the White Quarter, every crack is a memory survived.", at: [0.2, 3.8] },
    { text: "The Mender reads it aloud.", at: [4.0, 6.8] },
    { text: "Then dresses it in gold.", at: [7.0, 11.0] },
  ],
  caption: "Mended is the most beautiful word in our language.",
  captionAt: [11.3, 15],
  // The gold seam is the cover: the finished piece first.
  coverAt: 12,
  stack: [
    { kind: "layer", id: "plate", src: "mend-plate.png", depth: 1, anchor: { x: 0.5, y: 0.5 }, at: on(512, 768), width: PLATE_DRAWN },
    // Dust turning in the window's beam where it crosses the floor.
    { kind: "motes", area: { ...on(120, 900), w: 760 * k, h: 560 * k }, depth: 1, count: 46, size: [1.4, 3.6], opacity: 0.45, color: [255, 236, 190] },
    {
      kind: "layer",
      id: "bisque",
      src: "mend-bisque.png",
      depth: 1,
      anchor: { x: BISQUE.anchor.x / 1024, y: BISQUE.anchor.y / 1536 },
      at: on(BISQUE.floor.x, BISQUE.floor.y),
      width: 1024 * BISQUE.scale * k,
      shadow: { rx: 230, ry: 28, opacity: 0.4 },
      // Breathing, hardly there: she is porcelain.
      motions: [{ kind: "sway", angle: 0.3, period: 4 }],
      moment: {
        change: { kind: "become", src: "mend-bisque-gilded.png", reveal: { kind: "wipe", from: "top" } },
        leadIn: 0,
        // The crack runs down from the temple, so the gold is wiped down it over nearly three seconds.
        duration: 2.8,
        hold: 15,
        onTap: true,
        at: GATE.start,
      },
    },
    // The table with the gold leaf, nearer than the room: it falls away below the frame as the camera pushes in.
    {
      kind: "layer",
      id: "table",
      src: "mend-table.png",
      depth: 1.25,
      anchor: { x: 0.5, y: 1 },
      at: { x: FRAME.width / 2 + 1.25 * lookAt(0, 470, 720).x, y: FRAME.height + 30 + 1.25 * lookAt(0, 470, 720).y },
      width: 1400,
    },
  ],
  grade: { tint: { color: [255, 205, 170], amount: 0.04 }, vignette: 0.3 },
  sound: {
    ambience: [
      // The Bisque Mending Song (the setting's songbook; the maintainer's recording, on both Kind Country
      // campaigns' soundboards), verse 1 from 0:33.2: "Cracked is not broken, / Broken is not gone" under the first
      // lines, "Gone is not the end of it, / Hold the pieces on" as the gold runs, and "Mended with a thread of gold"
      // as the caption "Mended is the most beautiful word" arrives (line times from a transcription, 25 Nov 2026).
      {
        src: "https://cdn.dungeongrimoire.com/sounds/fc8ae595-641f-4127-87ad-03588f3710d1/a69c30a5-ea07-47fd-8dd6-b98b422983fb.mp3",
        gain: 0.8,
        clip: [33.2, 48.2],
        at: 0,
      },
      // A soft bell as the gold starts down the crack, under the song.
      { src: "https://cdn.dungeongrimoire.com/sounds/library/foley/sfx-100-pack--bell-01.ogg", gain: 1.6, clip: [0, 3], at: GATE.start },
    ],
  },
};
