import type { Component } from "vue";
import { normaliseTheme, type ThemeOption } from "@/lib/audio/audioThemes";
import { KIND_OF_CATEGORY, SOUND_KIND_ICON } from "@/lib/audio/soundKinds";
import type { Sound, SoundCategory, SoundboardPlaylist } from "@/types/sound.types";

/** Something a picker row can be listened to through. */
export type AuditionSource =
  | { kind: "playlist"; playlist: SoundboardPlaylist }
  | { kind: "sound"; sound: Sound };

export interface SoundPickerRow {
  key: string;
  title: string;
  detail: string;
  icon: Component;
  sources: AuditionSource[];
}

/** What a picker chooses when it names one row rather than a label. */
export type ConcreteSoundType = "sound" | "audio_scene" | "playlist";

const SOUND_DETAIL: Record<SoundCategory, string> = {
  music: "music sound",
  ambient: "ambient sound",
  effects: "sound effect",
};

/** "Scene: X", "Music playlist: X" or "2 scenes"; `named` lists the names too. */
function describeOption(option: ThemeOption, named: boolean): string {
  const [first] = option.playlists;
  if (first !== undefined) {
    const single = first.playlist_type === "ambient" ? "Scene" : "Music playlist";
    if (option.playlists.length === 1) return `${single}: ${first.name}`;
    const plural = first.playlist_type === "ambient" ? "scenes" : "music playlists";
    const count = `${option.playlists.length} ${plural}`;
    return named ? `${count}: ${option.playlists.map((p) => p.name).join(", ")}` : count;
  }
  const count = `${option.sounds.length} loose ${option.sounds.length === 1 ? "sound" : "sounds"}`;
  return named ? `${count}: ${option.sounds.map((s) => s.name).join(", ")}` : count;
}

function playlistIcon(playlist: SoundboardPlaylist): Component {
  return playlist.playlist_type === "ambient" ? SOUND_KIND_ICON.scene : SOUND_KIND_ICON.playlist;
}

export function themeRows(options: readonly ThemeOption[]): SoundPickerRow[] {
  return options.map((option) => {
    const [first] = option.playlists;
    const [loose] = option.sounds;
    const icon = first !== undefined ? playlistIcon(first) : SOUND_KIND_ICON[KIND_OF_CATEGORY[loose.category]];
    return {
      key: option.key,
      title: option.label,
      detail: describeOption(option, true),
      icon,
      sources:
        option.playlists.length > 0
          ? option.playlists.map((playlist): AuditionSource => ({ kind: "playlist", playlist }))
          : option.sounds.map((sound): AuditionSource => ({ kind: "sound", sound })),
    };
  });
}

export function concreteRows(
  type: ConcreteSoundType,
  playlists: readonly SoundboardPlaylist[],
  sounds: readonly Sound[],
): SoundPickerRow[] {
  if (type === "sound") {
    return sounds.map((sound) => ({
      key: sound.id,
      title: sound.name,
      detail: SOUND_DETAIL[sound.category],
      icon: SOUND_KIND_ICON[KIND_OF_CATEGORY[sound.category]],
      sources: [{ kind: "sound", sound }],
    }));
  }
  const wanted = type === "audio_scene" ? "ambient" : "music";
  return playlists
    .filter((playlist) => playlist.playlist_type === wanted)
    .map((playlist) => ({
      key: playlist.id,
      title: playlist.name,
      detail: type === "audio_scene" ? "Ambient scene" : "Music playlist",
      icon: playlistIcon(playlist),
      sources: [{ kind: "playlist", playlist }],
    }));
}

/** The short line under a saved label on a closed field. */
export function themeSummary(theme: string, options: readonly ThemeOption[]): string {
  const key = normaliseTheme(theme);
  const option = options.find((o) => o.key === key);
  return option === undefined ? "Nothing tagged yet" : describeOption(option, false);
}
