import { describe, expect, it } from "vitest";
import { themeOptions } from "@/lib/audio/audioThemes";
import { concreteRows, themeRows, themeSummary } from "@/lib/audio/soundPickerRows";
import type { Sound, SoundboardPlaylist } from "@/types/sound.types";

const playlist = (id: string, type: "music" | "ambient", tags: string[] = []): SoundboardPlaylist =>
  ({ id, name: id, playlist_type: type, tags }) as SoundboardPlaylist;
const sound = (id: string, tags: string[] = []): Sound =>
  ({ id, name: id, category: "ambient", tags }) as Sound;

const options = themeOptions(
  "ambient",
  [playlist("Rainy Tavern", "ambient", ["inn"]), playlist("Cave", "ambient", ["deep"]), playlist("Mine", "ambient", ["deep"])],
  [sound("Wind", ["moor"]), sound("Crows", ["marsh"]), sound("Frogs", ["marsh"])],
);

describe("themeRows", () => {
  // Bug: a wrong singular or plural, or a count that names the wrong kind of thing.
  it("says what answers each label", () => {
    expect(themeRows(options).map((row) => row.detail)).toEqual([
      "2 scenes: Cave, Mine",
      "Scene: Rainy Tavern",
      "2 loose sounds: Crows, Frogs",
      "1 loose sound: Wind",
    ]);
  });

  // Bug: a row with two playlists can only ever be listened to through the first.
  it("carries every candidate as something to listen to", () => {
    expect(themeRows(options)[0].sources).toHaveLength(2);
  });
});

describe("themeSummary", () => {
  // Bug: a saved label spelled differently reads as unused; an unused one reads as answered.
  it.each([
    [" DEEP ", "2 scenes"],
    ["inn", "Scene: Rainy Tavern"],
    ["crypt", "Nothing tagged yet"],
  ])("sums up %s", (label, line) => {
    expect(themeSummary(label, options)).toBe(line);
  });
});

describe("concreteRows", () => {
  const playlists = [playlist("march", "music"), playlist("harbour", "ambient")];

  // Bug: choosing a scene offers music playlists, or the other way round.
  it.each([
    ["audio_scene", ["harbour"]],
    ["playlist", ["march"]],
    ["sound", ["gull"]],
  ] as const)("lists only what a %s field can hold", (type, keys) => {
    expect(concreteRows(type, playlists, [sound("gull")]).map((row) => row.key)).toEqual(keys);
  });
});
