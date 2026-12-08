import { computed, type ComputedRef } from "vue";
import { storeToRefs } from "pinia";
import { useCampaignStore } from "@/stores/campaign";
import { useSoundboardStore } from "@/stores/soundboard";
import { useDeck } from "@/composables/soundboard/useDeck";
import { useDeckResolved, type DeckPadInfo } from "@/composables/soundboard/useDeckResolved";
import { useNowPlaying } from "@/composables/soundboard/useNowPlaying";
import { useSounds } from "@/composables/soundboard/useSounds";
import {
  useCreatePlaylist,
  usePlaylists,
  usePlaylistsTracks,
  useReplacePlaylistTracks,
  type PlaylistTrackInput,
} from "@/composables/soundboard/useSoundboardPlaylists";
import { useToast } from "@/composables/useToast";
import { effectiveLaunchMode, effectiveLoop, mixDiffers, modeWordOf } from "@/lib/audio/deck/deckModel";
import { padHueOf, type PadHue } from "@/lib/audio/soundCategories";
import type { AudioEffectPreset, PlaylistTrackWithSound, Sound, SoundCategory } from "@/types/sound.types";

/**
 * "Now playing · the mix": one row per audible thing, with the faders and the
 * "Sounds like" choice that change what is playing now and never the pad.
 * Built on `useNowPlaying`, which also feeds the deck's Now chips, so the two
 * cannot disagree about what is audible. The mixer works locked or not.
 */

export interface MixLayer {
  soundId: string;
  name: string;
  /** "Layer · loops", or "Fires every 20–40 s". */
  meta: string;
  level: number;
  random: boolean;
  setLevel(level: number): void;
  fire(): void;
}

export interface MixRow {
  key: string;
  kind: "sound" | "playlist" | "scene";
  name: string;
  meta: string;
  hue: PadHue;
  volume: number;
  effect: AudioEffectPreset;
  /** False when the sound's file is unknown, so there is nothing to put an effect on. */
  canSetEffect: boolean;
  setVolume(volume: number): void;
  setEffect(preset: AudioEffectPreset): void;
  stop(): void;
  /** Present only for a row that belongs to a pad whose saved mix differs from what plays. */
  keep: (() => void) | null;
  layers: MixLayer[];
}

const CATEGORY_WORD: Record<SoundCategory, string> = { music: "Music", ambient: "Ambient", effects: "Effects" };

/** "every 20–40 s", or "every 1–2 min" once both ends reach a minute. */
export function intervalWords(minSeconds: number, maxSeconds: number): string {
  if (minSeconds >= 60 && maxSeconds >= 60) {
    return `every ${Math.round(minSeconds / 60)}–${Math.round(maxSeconds / 60)} min`;
  }
  return `every ${Math.round(minSeconds)}–${Math.round(maxSeconds)} s`;
}

export interface NowPlayingMix {
  rows: ComputedRef<MixRow[]>;
  isSilent: ComputedRef<boolean>;
  canSaveScene: ComputedRef<boolean>;
  saveAsScene(): Promise<void>;
  fadeAll(): void;
  stopAll(): void;
}

export function useNowPlayingMix(): NowPlayingMix {
  const store = useSoundboardStore();
  const deck = useDeck();
  const { resolved } = useDeckResolved();
  const now = useNowPlaying();
  const { data: sounds } = useSounds();
  const toast = useToast();
  const { activeCampaignId } = storeToRefs(useCampaignStore());
  const { data: playlists } = usePlaylists();
  const { mutateAsync: createPlaylist } = useCreatePlaylist();
  const { mutateAsync: replaceTracks } = useReplacePlaylistTracks();

  const { byPlaylist } = usePlaylistsTracks(() => now.scenes.value.map((scene) => scene.playlistId));

  function soundById(id: string): Sound | undefined {
    return sounds.value?.find((s) => s.id === id);
  }

  /** The pad a row belongs to: a sound pad that has the sound as a take, or the pad of the running playlist. */
  function padOfSound(soundId: string): DeckPadInfo | null {
    for (const info of resolved.value.values()) {
      if (info.kind === "sound" && info.pad.takes.some((take) => take.sound_id === soundId)) return info;
    }
    return null;
  }

  function padOfPlaylist(playlistId: string): DeckPadInfo | null {
    for (const info of resolved.value.values()) {
      if (info.kind !== "sound" && info.pad.playlist_id === playlistId) return info;
    }
    return null;
  }

  /** Keep only when the live value differs from what the pad saved; one comparison, the controller's. */
  function keepFor(info: DeckPadInfo | null): (() => void) | null {
    if (info === null) return null;
    const live = deck.liveMix(info.pad.id);
    if (!mixDiffers({ volume: info.pad.volume, effect: info.pad.effect }, live)) return null;
    return () => deck.keepMix(info.pad.id);
  }

  function effectOfSound(id: string): AudioEffectPreset {
    const preset = store.soundEffects[id];
    return preset === undefined ? "none" : preset;
  }

  function soundVolume(id: string): number {
    const state = store.playbackStates[id];
    return state === undefined ? 1 : state.volume;
  }

  function layerMeta(track: PlaylistTrackWithSound | undefined, random: boolean): string {
    if (!random) return "Layer · loops";
    if (track === undefined) return "Fires at random";
    return `Fires ${intervalWords(track.min_interval_s, track.max_interval_s)}`;
  }

  const rows = computed<MixRow[]>(() => {
    const out: MixRow[] = [];

    const music = now.music.value;
    const running = store.activeMusicPlaylist;
    if (music !== null && running !== null) {
      out.push({
        key: `playlist:${music.playlistId}`,
        kind: "playlist",
        name: music.name,
        meta: `Playlist · ${music.position} of ${music.trackCount} · ${music.trackName}`,
        hue: padHueOf("playlist", null),
        volume: running.volume,
        effect: running.effect,
        canSetEffect: true,
        setVolume: (v) => store.setMusicPlaylistVolume(v),
        setEffect: (preset) => store.setMusicPlaylistEffect(preset),
        stop: music.stop,
        keep: keepFor(padOfPlaylist(music.playlistId)),
        layers: [],
      });
    }

    for (const scene of now.scenes.value) {
      const run = store.activeAmbientPlaylists.find((s) => s.playlistId === scene.playlistId);
      if (run === undefined) continue;
      const tracks = byPlaylist.value === undefined ? undefined : byPlaylist.value.get(scene.playlistId);
      const layers: MixLayer[] = run.soundIds.map((soundId) => {
        const track = tracks === undefined ? undefined : tracks.find((t) => t.sound_id === soundId);
        const random = run.generators[soundId] === true;
        const level = run.layerVolumes[soundId];
        const sound = soundById(soundId);
        return {
          soundId,
          name: track !== undefined ? track.sound.name : sound === undefined ? "???" : sound.name,
          meta: layerMeta(track, random),
          level: level === undefined ? 1 : level,
          random,
          setLevel: (v) => store.setLayerVolume(soundId, v),
          fire: () => store.fireSceneLayer(soundId),
        };
      });
      out.push({
        key: `scene:${scene.playlistId}`,
        kind: "scene",
        name: scene.name,
        meta: "Scene",
        hue: padHueOf("scene", null),
        volume: run.level,
        effect: run.effect,
        canSetEffect: true,
        setVolume: (v) => store.setSceneVolume(scene.playlistId, v),
        setEffect: (preset) => store.setSceneEffect(scene.playlistId, preset),
        stop: scene.stop,
        keep: keepFor(padOfPlaylist(scene.playlistId)),
        layers,
      });
    }

    for (const loose of now.loose.value) {
      const sound = soundById(loose.id);
      const info = padOfSound(loose.id);
      const meta =
        info === null
          ? CATEGORY_WORD[loose.category]
          : modeWordOf(
              effectiveLaunchMode(info.pad, info.category, info.kind),
              effectiveLoop(info.pad, info.category, info.kind),
            );
      out.push({
        key: `sound:${loose.id}`,
        kind: "sound",
        name: loose.name,
        meta,
        hue: padHueOf("sound", loose.category),
        volume: soundVolume(loose.id),
        effect: effectOfSound(loose.id),
        canSetEffect: sound !== undefined,
        setVolume: (v) => store.setVolume(loose.id, v),
        setEffect: (preset) => {
          if (sound !== undefined) store.setEffect(loose.id, sound.file_url, preset, loose.category);
        },
        stop: loose.stop,
        keep: keepFor(info),
        layers: [],
      });
    }
    return out;
  });

  const isSilent = computed(() => rows.value.length === 0);

  /** Loose non-music sounds and running scenes' loop layers, at the level they sound at now. */
  const sceneInputs = computed<PlaylistTrackInput[]>(() => {
    const inputs: PlaylistTrackInput[] = [];
    for (const loose of now.loose.value) {
      if (loose.category === "music") continue;
      inputs.push({ soundId: loose.id, layer: { layer_volume: soundVolume(loose.id) } });
    }
    for (const run of store.activeAmbientPlaylists) {
      for (const soundId of run.soundIds) {
        if (run.generators[soundId] === true) continue;
        const level = run.layerVolumes[soundId];
        inputs.push({ soundId, layer: { layer_volume: (level === undefined ? 1 : level) * run.level } });
      }
    }
    return inputs;
  });

  const canSaveScene = computed(() => sceneInputs.value.length > 0);

  // The least-new-UI route: a name from a counter, made at once, and a toast
  // that says so. The DM renames it in the playlist editor like any scene.
  async function saveAsScene(): Promise<void> {
    if (!canSaveScene.value || activeCampaignId.value === null) return;
    const existing = playlists.value === undefined ? [] : playlists.value;
    const scenes = existing.filter((p) => p.playlist_type === "ambient");
    const name = `Scene ${scenes.length + 1}`;
    try {
      const created = await createPlaylist({
        campaign_id: activeCampaignId.value,
        name,
        playlist_type: "ambient",
        shuffle: false,
        repeat: true,
        sort_order: existing.length,
      });
      await replaceTracks({ playlistId: created.id, tracks: sceneInputs.value });
      toast.success(`Saved as ${name}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save the scene");
    }
  }

  return {
    rows,
    isSilent,
    canSaveScene,
    saveAsScene,
    fadeAll: () => deck.dispatch({ type: "fadeAll" }),
    stopAll: () => deck.dispatch({ type: "stopAll" }),
  };
}
