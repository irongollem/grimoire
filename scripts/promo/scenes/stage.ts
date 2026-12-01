/** Where things stand in a Reel scene: a plate drawn `k` times its own size in a portrait frame, and the camera aimed at points on it. */
import type { Point } from "../../../src/lib/bookNook/scene.ts";

export const FRAME = { width: 1080, height: 1920 };
/** A portrait plate, as the painter's queue makes them. */
export const TALL = { width: 1024, height: 1536 };

export interface Stage {
  /** A point on the plate, in its own pixels, as a point in the frame before the camera moves it. */
  on(x: number, y: number): Point;
  /** A camera path point that centres plate point (x, y) at second `at`. */
  lookAt(at: number, x: number, y: number): { at: number; x: number; y: number };
  /** How wide the plate is drawn. */
  drawn: number;
  k: number;
}

/**
 * The camera's path is a shift applied before its push scales the room, so a point is aimed at with the push as it will
 * be at that second: unscaled, a strong push carries the view off to the side.
 */
export function stage({ plate = TALL, k, push, loop }: { plate?: { width: number; height: number }; k: number; push: number; loop: number }): Stage {
  const scaleAt = (t: number) => 1 + push * (0.5 - 0.5 * Math.cos((2 * Math.PI * t) / loop));
  const from = (x: number, y: number) => ({ x: (x - plate.width / 2) * k, y: (y - plate.height / 2) * k });
  return {
    k,
    drawn: plate.width * k,
    on(x, y) {
      const p = from(x, y);
      return { x: FRAME.width / 2 + p.x, y: FRAME.height / 2 + p.y };
    },
    lookAt(at, x, y) {
      const p = from(x, y);
      return { at, x: p.x * scaleAt(at), y: p.y * scaleAt(at) };
    },
  };
}

/** A Reel's spoken lines: each clip is played once, whole, from its second. */
export const spoken = (lines: { src: string; at: number; lasts: number }[]) => lines.map(({ src, at, lasts }) => ({ src, gain: 1, clip: [0, lasts] as [number, number], at }));

const LIBRARY = "https://cdn.dungeongrimoire.com/sounds/library";
/** The cells' own quiet: room tone and a drip, well under a voice. */
export const CELLS = [
  { src: `${LIBRARY}/dungeon/dungeon-ambience-loop.ogg`, gain: 0.2 },
  { src: `${LIBRARY}/dungeon/water-drip-loop.ogg`, gain: 0.12 },
];
export const sound = (path: string) => `${LIBRARY}/${path}`;

/**
 * The Crossing's theme, under its whole telling: the ferry's folk lullaby (Lyria 3.5, 25 Nov 2026; on both Kind Country
 * campaigns' soundboards), from second `from` of the tune for `lasts` seconds, well under a voice.
 */
export const FERRY_TUNE = (from: number, lasts: number) => ({
  src: "https://cdn.dungeongrimoire.com/sounds/fc8ae595-641f-4127-87ad-03588f3710d1/ai/783c2f34-5ac8-4c79-b98f-0ebdfb74a949.mp3",
  gain: 0.13,
  clip: [from, from + lasts] as [number, number],
  at: 0,
});
