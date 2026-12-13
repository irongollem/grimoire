import { describe, expect, it } from "vitest";
import type { Sound, SoundboardPlaylist } from "@/types/sound.types";
import { DRAG_PLAYLIST, DRAG_SOUND, NEW_MAX, NEW_WINDOW_MS, dragTypeFor, libraryRows, splitNew } from "./libraryRows";

function sound(over: Partial<Sound>): Sound {
  return {
    id: "s1", user_id: "u", campaign_id: "c", name: "Door slam", category: "effects",
    source_type: "upload", file_url: "https://example.test/a.mp3", storage_path: null, library_id: null,
    tags: [], attribution: null, attribution_url: null, thumbnail_url: null, artist: null,
    gain_trim: 1, created_at: "", updated_at: "", ...over,
  };
}

function playlist(over: Partial<SoundboardPlaylist>): SoundboardPlaylist {
  return {
    id: "p1", campaign_id: "c", user_id: "u", name: "Tavern", playlist_type: "ambient",
    shuffle: false, repeat: false, sort_order: 0, tags: [], library_scene_slug: null, created_at: "", updated_at: "", ...over,
  } as SoundboardPlaylist;
}

const ALL = { query: "", kind: "all" } as const;
const kindOf = (kind: "music" | "ambient" | "effects" | "scene" | "playlist") => ({ query: "", kind });

describe("libraryRows", () => {
  it("shows a Spotify album as a playlist and a single Spotify track as a track, never mixed up", () => {
    // Bug: a Spotify album listed as a sound would be placed as a take and never play right.
    const album = sound({ id: "sp", name: "Epic album", source_type: "spotify", file_url: "https://open.spotify.com/album/abc", category: "music" });
    const track = sound({ id: "tr", name: "One song", source_type: "spotify", file_url: "https://open.spotify.com/track/abc", category: "music" });
    expect(libraryRows([album, track], [], new Map(), kindOf("music")).map((r) => r.name)).toEqual(["One song"]);
    const lists = libraryRows([album, track], [], new Map(), kindOf("playlist"));
    expect(lists.map((r) => r.name)).toEqual(["Epic album"]);
    expect(lists[0]?.placement).toEqual({ kind: "sound", id: "sp" });
  });

  it("filters by search over name and tags", () => {
    const rows = libraryRows([sound({ id: "a", name: "Thunder", tags: ["storm"] }), sound({ id: "b", name: "Door" })], [], new Map(), {
      query: "storm", kind: "all",
    });
    expect(rows.map((r) => r.name)).toEqual(["Thunder"]);
  });

  it("maps each chip to its kind: Scenes are ambient playlists, Playlists music playlists, Tracks music sounds", () => {
    // Bug: Scenes listing a music playlist (or Tracks an effect) because the chip was matched on category alone.
    const sounds = [sound({ id: "m", name: "Song", category: "music" }), sound({ id: "e", name: "Slam", category: "effects" }), sound({ id: "a", name: "Wind", category: "ambient" })];
    const lists = [playlist({ id: "scene", name: "Tavern" }), playlist({ id: "pl", name: "Battle", playlist_type: "music" })];
    const names = (k: Parameters<typeof kindOf>[0]) => libraryRows(sounds, lists, new Map(), kindOf(k)).map((r) => r.name);
    expect(names("scene")).toEqual(["Tavern"]);
    expect(names("playlist")).toEqual(["Battle"]);
    expect(names("music")).toEqual(["Song"]);
    expect(names("effects")).toEqual(["Slam"]);
    expect(names("ambient")).toEqual(["Wind"]);
  });

  it("All interleaves sounds, scenes and playlists A to Z", () => {
    // Bug: All listing sounds first and then lists would not be one A to Z list.
    const rows = libraryRows([sound({ id: "a", name: "Door" }), sound({ id: "b", name: "Zap" })], [playlist({ name: "Tavern" }), playlist({ id: "p2", name: "Battle", playlist_type: "music" })], new Map(), ALL);
    expect(rows.map((r) => r.name)).toEqual(["Battle", "Door", "Tavern", "Zap"]);
  });

  it("counts a scene's layers and a playlist's tracks in the meta line, and nothing for a sound", () => {
    // Bug: a count read from the wrong playlist id would badge every scene with the same number.
    const scenes = libraryRows([], [playlist({ name: "A" }), playlist({ id: "p3", name: "B" })], new Map([["p1", 1], ["p3", 4]]), kindOf("scene"));
    expect(scenes.map((r) => r.meta)).toEqual(["Scene · 1 layer", "Scene · 4 layers"]);
    expect(libraryRows([], [playlist({ id: "p2", playlist_type: "music" })], new Map([["p2", 3]]), ALL)[0]?.meta).toBe("Playlist · 3 tracks");
    expect(libraryRows([sound({ id: "a", category: "effects" })], [], new Map(), ALL)[0]?.meta).toBe("Effect");
  });

  it("tells a music track from a playlist and an ambience track from a scene", () => {
    // Bug: the colour is shared within a category, so a row that took its kind from the category alone would call a scene an ambience track.
    const sounds = [sound({ id: "m", name: "1", category: "music" }), sound({ id: "a", name: "2", category: "ambient" }), sound({ id: "e", name: "3", category: "effects" })];
    expect(libraryRows(sounds, [], new Map(), ALL).map((r) => r.kind)).toEqual(["music", "ambience", "effect"]);
    expect(libraryRows([], [playlist({})], new Map(), ALL)[0]?.kind).toBe("scene");
    expect(libraryRows([], [playlist({ id: "p2", playlist_type: "music" })], new Map(), ALL)[0]?.kind).toBe("playlist");
  });

  it("names the drag type by what is dragged", () => {
    expect(dragTypeFor({ kind: "sound", id: "x" })).toBe(DRAG_SOUND);
    expect(dragTypeFor({ kind: "playlist", id: "x" })).toBe(DRAG_PLAYLIST);
  });
});

describe("splitNew", () => {
  const NOW = Date.parse("2026-12-08T12:00:00Z");
  const row = (id: string, ageMs: number | null) =>
    libraryRows([sound({ id, name: id, created_at: ageMs === null ? "" : new Date(NOW - ageMs).toISOString() })], [], new Map(), ALL)[0]!;

  it("is new for under three days; exactly three days old is no longer new", () => {
    // Bug: an off-by-one at the window edge keeps a three-day-old track pinned on top.
    const { fresh, rest } = splitNew([row("edge", NEW_WINDOW_MS), row("inside", NEW_WINDOW_MS - 1)], NOW);
    expect(fresh.map((r) => r.name)).toEqual(["inside"]);
    expect(rest.map((r) => r.name)).toEqual(["edge"]);
  });

  it("lists the newest first, at most five, and does not repeat them in the rest", () => {
    // Bug: a sixth new row crowding the top, or a new row shown twice.
    const rows = Array.from({ length: NEW_MAX + 2 }, (_, i) => row(`r${i}`, (i + 1) * 1000));
    const { fresh, rest } = splitNew(rows, NOW);
    expect(fresh.map((r) => r.name)).toEqual(["r0", "r1", "r2", "r3", "r4"]);
    expect(rest.map((r) => r.name)).toEqual(["r5", "r6"]);
  });

  it("never treats an undated row as new", () => {
    // Bug: Date.parse of an empty string is NaN, and a NaN comparison must not slip through as new.
    expect(splitNew([row("x", null)], NOW).fresh).toEqual([]);
  });
});
