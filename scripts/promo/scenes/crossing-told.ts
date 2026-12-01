/** The two episodes of The Crossing whose pictures were made before the story was (1 Dec 2026): the hilltop and the ferry, told. */
import { cupTown } from "./cup-town.ts";
import { ferry } from "./ferry.ts";
import type { ReelScene } from "./reel.ts";
import { FERRY_TUNE, sound, spoken } from "./stage.ts";

/** 1: you wake on checkered grass. */
export const crossing1: ReelScene = {
  ...cupTown,
  id: "crossing-1",
  title: "You wake on checkered grass",
  duration: 15,
  story: [
    { text: "Each square of grass smells of something.", at: [0.2, 3.8] },
    { text: "You do not remember arriving.", at: [4.1, 6.8] },
    { text: "Below you, a town inside a teacup.", at: [7.1, 10.7] },
  ],
  caption: "Where do you go first?",
  captionAt: [11.0, 15],
  tagline: undefined,
  coverAt: 12,
  sound: {
    ambience: [
      { src: sound("wind/park-wind.ogg"), gain: 0.14 },
      FERRY_TUNE(16, 15),
      ...spoken([
        { src: "crs1-line-1.wav", at: 0.5, lasts: 3.0 },
        { src: "crs1-line-2.wav", at: 4.2, lasts: 2.0 },
        { src: "crs1-line-3.wav", at: 7.3, lasts: 2.85 },
        { src: "crs1-line-4.wav", at: 11.3, lasts: 1.24 },
      ]),
    ],
  },
};

/** When he holds the basket out: as he names the fare. */
const OFFER = 9.4;

/** 9: the fare. Crumble speaks (the Australian voice the maintainer chose, three semitones up), so the line before says "someone small", not "a child". */
export const crossing9: ReelScene = {
  ...ferry,
  id: "crossing-9",
  title: "The fare",
  // Long enough for the lullaby's phrase to end.
  duration: 18.8,
  stack: ferry.stack.map((item) => (item.kind === "layer" && item.moment ? { ...item, moment: { ...item.moment, at: OFFER } } : item)),
  story: [
    { text: "A cottage. A lantern. A raft of toast.", at: [0.2, 4.8] },
    { text: "And on the dock, someone small.", at: [5.4, 8.6] },
    { text: "The fare is one small thing you no longer need.", at: [8.9, 12.9] },
  ],
  caption: "What would you give?",
  captionAt: [13.1, 18.8],
  tagline: undefined,
  coverAt: 11.5,
  sound: {
    ambience: [
      FERRY_TUNE(0.9, 18.8),
      { src: sound("foley/sfx-100-pack--bell-03.ogg"), gain: 1.2, clip: [0, 1.8], at: OFFER - 0.3 },
      ...spoken([
        { src: "crs9-line-1.wav", at: 0.4, lasts: 3.94 },
        { src: "crs9-line-2.wav", at: 5.5, lasts: 2.6 },
        { src: "crs9-line-3-up.wav", at: 9.2, lasts: 3.4 },
        { src: "crs9-line-4.wav", at: 13.4, lasts: 1.36 },
      ]),
    ],
  },
};
