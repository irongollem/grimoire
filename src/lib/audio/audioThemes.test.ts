import { describe, it, expect } from "vitest";
import {
  normaliseTheme,
  tagsIncludeTheme,
  collectThemes,
  themePlaylists,
  themeSounds,
  resolveAudioTheme,
  SILENCE_THEME,
  isSilenceTheme,
  themeOptions,
} from "@/lib/audio/audioThemes";
import type { Sound, SoundboardPlaylist } from "@/types/sound.types";

function playlist(over: Partial<SoundboardPlaylist> & { id: string }): SoundboardPlaylist {
  return {
    campaign_id: "c", user_id: "u", name: over.id,
    playlist_type: "music", shuffle: false, repeat: true, sort_order: 0,
    tags: [], created_at: "", updated_at: "",
    ...over,
  } as SoundboardPlaylist;
}

function sound(over: Partial<Sound> & { id: string }): Sound {
  return {
    user_id: "u", campaign_id: "c", name: over.id,
    category: "music", source_type: "upload", file_url: "https://example.test/a.mp3",
    storage_path: null, tags: [], attribution: null, attribution_url: null,
    thumbnail_url: null, artist: null, gain_trim: 1, created_at: "", updated_at: "",
    ...over,
  } as Sound;
}

describe("normaliseTheme", () => {
  it("ignores case and surrounding whitespace", () => {
    expect(normaliseTheme("  Battle Music ")).toBe("battle music");
  });

  it("collapses runs of whitespace", () => {
    expect(normaliseTheme("battle   music")).toBe("battle music");
  });
});

describe("tagsIncludeTheme", () => {
  it("matches regardless of how either side was typed", () => {
    expect(tagsIncludeTheme(["Battle"], "battle")).toBe(true);
    expect(tagsIncludeTheme(["battle"], " BATTLE ")).toBe(true);
  });

  it("requires a whole-tag match rather than a substring", () => {
    // "battle" must not be answered by a "battlefield ambience" tag — the DM
    // labelled that for something else.
    expect(tagsIncludeTheme(["battlefield"], "battle")).toBe(false);
  });

  it("never matches an empty theme, not even a blank tag", () => {
    expect(tagsIncludeTheme(["battle"], "")).toBe(false);
    expect(tagsIncludeTheme(["battle"], "   ")).toBe(false);
    expect(tagsIncludeTheme(["", "  "], "")).toBe(false);
  });
});

describe("collectThemes", () => {
  it("dedupes case-insensitively but keeps the first spelling", () => {
    const themes = collectThemes(
      [playlist({ id: "p1", tags: ["Battle", "boss"] })],
      [sound({ id: "s1", tags: ["battle", "tavern"] })],
    );
    expect(themes).toEqual(["silence", "Battle", "boss", "tavern"]);
  });

  it("lists the labels alphabetically after silence, whatever order the rows came in", () => {
    const themes = collectThemes([playlist({ id: "p", tags: ["zebra", "Apple"] })], [sound({ id: "s", tags: ["mango"] })]);
    expect(themes).toEqual(["silence", "Apple", "mango", "zebra"]);
  });

  it("drops blank tags", () => {
    expect(collectThemes([playlist({ id: "p", tags: ["  ", "calm"] })], [])).toEqual(["silence", "calm"]);
  });

  it("always offers silence, even when nothing has ever been labelled", () => {
    expect(collectThemes([playlist({ id: "p" })], [sound({ id: "s" })])).toEqual(["silence"]);
  });

  it("folds a literal 'silence' tag into the one reserved entry rather than duplicating it", () => {
    expect(collectThemes([playlist({ id: "p", tags: ["Silence", "calm"] })], [])).toEqual(["silence", "calm"]);
  });
});

describe("isSilenceTheme", () => {
  it("matches the reserved label regardless of case or whitespace", () => {
    expect(isSilenceTheme(SILENCE_THEME)).toBe(true);
    expect(isSilenceTheme(" Silence ")).toBe(true);
  });

  it("is false for a real theme, null, undefined or blank", () => {
    expect(isSilenceTheme("dungeon-wet")).toBe(false);
    expect(isSilenceTheme(null)).toBe(false);
    expect(isSilenceTheme(undefined)).toBe(false);
    expect(isSilenceTheme("")).toBe(false);
  });
});

describe("candidate filtering", () => {
  const playlists = [
    playlist({ id: "battle-music", playlist_type: "music", tags: ["battle"] }),
    playlist({ id: "battle-scene", playlist_type: "ambient", tags: ["battle"] }),
    playlist({ id: "calm-music", playlist_type: "music", tags: ["calm"] }),
  ];

  it("restricts playlists to the slot's own type", () => {
    expect(themePlaylists("battle", "music", playlists).map((p) => p.id)).toEqual(["battle-music"]);
    expect(themePlaylists("battle", "ambient", playlists).map((p) => p.id)).toEqual(["battle-scene"]);
  });

  it("restricts sounds to the matching category", () => {
    const sounds = [
      sound({ id: "war-drums", category: "music", tags: ["battle"] }),
      sound({ id: "clash", category: "effects", tags: ["battle"] }),
    ];
    expect(themeSounds("battle", "music", sounds).map((s) => s.id)).toEqual(["war-drums"]);
  });
});

describe("resolveAudioTheme", () => {
  const playlists = [
    playlist({ id: "p-a", playlist_type: "music", tags: ["battle"] }),
    playlist({ id: "p-b", playlist_type: "music", tags: ["Battle"] }),
    playlist({ id: "p-ambient", playlist_type: "ambient", tags: ["battle"] }),
  ];
  const sounds = [sound({ id: "s-a", category: "music", tags: ["battle"] })];

  it("prefers a playlist over a loose sound", () => {
    const match = resolveAudioTheme("battle", "music", playlists, sounds, () => 0);
    expect(match).toEqual({ kind: "playlist", playlist: playlists[0] });
  });

  it("varies across matching playlists, which is what makes repeat combats bearable", () => {
    const first = resolveAudioTheme("battle", "music", playlists, sounds, () => 0);
    const second = resolveAudioTheme("battle", "music", playlists, sounds, () => 1);
    expect(first).not.toEqual(second);
    expect(second).toEqual({ kind: "playlist", playlist: playlists[1] });
  });

  it("falls back to a loose sound when no playlist answers", () => {
    const match = resolveAudioTheme("battle", "music", [], sounds, () => 0);
    expect(match).toEqual({ kind: "sound", sound: sounds[0] });
  });

  it("returns null when nothing answers the theme", () => {
    // The caller must then leave the board completely alone — silence the DM
    // chose beats silence we chose.
    expect(resolveAudioTheme("dragon", "music", playlists, sounds)).toBeNull();
  });

  it("returns null for an empty theme rather than picking arbitrarily", () => {
    expect(resolveAudioTheme("", "music", playlists, sounds)).toBeNull();
  });

  it("does not look in the other slot when its own is empty", () => {
    // An ambient "battle" scene exists, but a music request must not grab it.
    expect(resolveAudioTheme("battle", "music", [playlists[2]], [])).toBeNull();
  });

  it("takes the first candidate when the picker returns something that is not a number", () => {
    const match = resolveAudioTheme("battle", "music", playlists, sounds, () => NaN);
    expect(match).toEqual({ kind: "playlist", playlist: playlists[0] });
  });

  it("survives a picker that returns out of range", () => {
    const match = resolveAudioTheme("battle", "music", playlists, sounds, () => 99);
    expect(match).toEqual({ kind: "playlist", playlist: playlists[1] });
  });
});

describe("themeOptions", () => {
  const playlists = [
    playlist({ id: "war", playlist_type: "music", tags: ["Battle", "Silence"] }),
    playlist({ id: "rain", playlist_type: "ambient", tags: ["weather"] }),
  ];

  // Bug: the field suggested every label, so an ambient place could pick one that plays nothing.
  it("does not offer an ambient field a label only music playlists or sounds carry", () => {
    const options = themeOptions("ambient", playlists, [sound({ id: "s", category: "music", tags: ["drums"] })]);
    expect(options.map((o) => o.label)).toEqual(["weather"]);
  });

  // Bug: a preview would offer a loose file that the real trigger never plays.
  it("lists loose sounds only when no playlist answers the label", () => {
    const sounds = [sound({ id: "s1", tags: ["battle"] }), sound({ id: "s2", tags: ["chase"] })];
    const options = themeOptions("music", playlists, sounds);
    expect(options.map((o) => [o.key, o.playlists.map((p) => p.id), o.sounds.map((s) => s.id)])).toEqual([
      ["battle", ["war"], []],
      ["chase", [], ["s2"]],
    ]);
  });

  // Bug: a tag literally called "silence" shows as a playable label beside the real Silence choice.
  it("never offers silence as a label", () => {
    expect(themeOptions("music", playlists, []).map((o) => o.key)).toEqual(["battle"]);
  });
});
