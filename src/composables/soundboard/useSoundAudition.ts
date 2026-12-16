/**
 * Listening to a sound before choosing it, in a picker.
 *
 * It plays through its own audio elements, never through the soundboard store:
 * a play or stop there is read by the automatic triggers as the DM taking over
 * the music (see `useAudioThemeTriggers`). Only the master volume is read.
 */
import { onScopeDispose, ref } from "vue";
import { useFetchPlaylistTracks } from "@/composables/soundboard/useSoundboardPlaylists";
import { useToast } from "@/composables/useToast";
import { useSoundboardStore } from "@/stores/soundboard";
import type { AuditionSource } from "@/lib/audio/soundPickerRows";
import type { Sound } from "@/types/sound.types";

export type { AuditionSource };

/** A scene can hold many layers; this many is enough to know it by. */
const MAX_LAYERS = 4;
const SPOTIFY_REASON = "Spotify tracks play from the deck";

interface Clip {
  url: string;
  volume: number;
  loop: boolean;
}

const isSpotify = (sound: Sound): boolean => sound.source_type === "spotify";
const sourceId = (source: AuditionSource): string =>
  source.kind === "sound" ? source.sound.id : source.playlist.id;
const sourceName = (source: AuditionSource): string =>
  source.kind === "sound" ? source.sound.name : source.playlist.name;

export function useSoundAudition() {
  const store = useSoundboardStore();
  const fetchTracks = useFetchPlaylistTracks();
  const toast = useToast();

  const playingKey = ref<string | null>(null);
  const loadingKey = ref<string | null>(null);
  const playingName = ref<string | null>(null);
  /** Why a source turned out to have nothing to play, once its tracks were read. */
  const unplayable = ref<Record<string, string>>({});

  let elements: HTMLAudioElement[] = [];
  /** Moved on by every halt, so a load that finishes late starts nothing. */
  let generation = 0;
  /** Which source of a row plays on its next press. */
  const nextSource = new Map<string, number>();

  function blockedReason(source: AuditionSource): string | null {
    if (source.kind === "sound" && isSpotify(source.sound)) return SPOTIFY_REASON;
    const found = unplayable.value[sourceId(source)];
    return found === undefined ? null : found;
  }

  /** The clips a source plays as, or the reason it has none. */
  async function clipsFor(source: AuditionSource): Promise<Clip[] | string> {
    if (source.kind === "sound") {
      const { sound } = source;
      if (isSpotify(sound)) return SPOTIFY_REASON;
      return [{ url: sound.file_url, volume: sound.gain_trim, loop: false }];
    }

    const tracks = await fetchTracks(source.playlist.id);
    if (tracks.length === 0) return "No tracks in it yet";
    const files = tracks.filter((t) => !isSpotify(t.sound));
    if (files.length === 0) return SPOTIFY_REASON;

    if (source.playlist.playlist_type === "music") {
      const [{ sound }] = files;
      return [{ url: sound.file_url, volume: sound.gain_trim, loop: false }];
    }
    const layers = files.filter((t) => !t.is_generator).slice(0, MAX_LAYERS);
    if (layers.length === 0) return "Only random effects, which play from the deck";
    return layers.map((t) => ({
      url: t.sound.file_url,
      volume: t.layer_volume * t.sound.gain_trim,
      loop: true,
    }));
  }

  function start(key: string, source: AuditionSource, clips: readonly Clip[]): void {
    const mine = generation;
    let refused = 0;
    playingKey.value = key;
    playingName.value = sourceName(source);
    loadingKey.value = null;
    elements = clips.map((clip) => {
      const audio = new Audio(clip.url);
      audio.volume = Math.max(0, Math.min(1, clip.volume * store.masterVolume));
      audio.loop = clip.loop;
      audio.onended = () => {
        if (mine === generation) halt();
      };
      audio.play().catch(() => {
        if (mine !== generation) return;
        refused += 1;
        if (refused === clips.length) halt();
      });
      return audio;
    });
  }

  function halt(): void {
    generation += 1;
    for (const audio of elements) {
      audio.onended = null;
      audio.pause();
      audio.src = "";
    }
    elements = [];
    playingKey.value = null;
    playingName.value = null;
    loadingKey.value = null;
  }

  /** Silence the preview and forget what was found unplayable, since the DM may fix it next. */
  function stop(): void {
    halt();
    unplayable.value = {};
  }

  async function toggle(key: string, sources: readonly AuditionSource[]): Promise<void> {
    if (playingKey.value === key || loadingKey.value === key) {
      halt();
      return;
    }
    halt();
    const mine = generation;
    loadingKey.value = key;

    const stored = nextSource.get(key);
    const first = stored === undefined ? 0 : stored;
    for (let step = 0; step < sources.length; step += 1) {
      const index = (first + step) % sources.length;
      const source = sources[index];
      let clips: Clip[] | string;
      try {
        clips = await clipsFor(source);
      } catch {
        if (mine !== generation) return;
        loadingKey.value = null;
        toast.error("Couldn't load that to listen to. Try again.");
        return;
      }
      if (mine !== generation) return;
      if (typeof clips === "string") {
        unplayable.value = { ...unplayable.value, [sourceId(source)]: clips };
        continue;
      }
      nextSource.set(key, index + 1);
      start(key, source, clips);
      return;
    }
    loadingKey.value = null;
  }

  onScopeDispose(stop);

  return { playingKey, loadingKey, playingName, blockedReason, toggle, stop };
}
