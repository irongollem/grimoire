import { flushPromises } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope } from "vue";
import { useSoundAudition, type AuditionSource } from "@/composables/soundboard/useSoundAudition";
import type { PlaylistTrackWithSound, Sound, SoundboardPlaylist } from "@/types/sound.types";

const store = vi.hoisted(() => ({ masterVolume: 0.5, play: vi.fn(), pause: vi.fn(), stop: vi.fn(), stopAll: vi.fn() }));
const fetchTracks = vi.hoisted(() => vi.fn<(id: string) => Promise<PlaylistTrackWithSound[]>>());
vi.mock("@/stores/soundboard", () => ({ useSoundboardStore: () => store }));
vi.mock("@/composables/soundboard/useSoundboardPlaylists", () => ({ useFetchPlaylistTracks: () => fetchTracks }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn() }) }));

let made: FakeAudio[] = [];
let refuse = false;
class FakeAudio {
  volume = 1;
  loop = false;
  paused = true;
  onended: (() => void) | null = null;
  src: string;
  url: string;
  constructor(url: string) {
    this.src = url;
    this.url = url;
    made.push(this);
  }
  play(): Promise<void> {
    if (refuse) return Promise.reject(new Error("NotAllowedError"));
    this.paused = false;
    return Promise.resolve();
  }
  pause(): void {
    this.paused = true;
  }
}

const sound = (id: string, over: Partial<Sound> = {}): Sound =>
  ({ id, name: id, source_type: "upload", file_url: `${id}.mp3`, gain_trim: 1, ...over }) as Sound;
const loose = (id: string, over: Partial<Sound> = {}): AuditionSource => ({ kind: "sound", sound: sound(id, over) });
const scene = (id: string, type: "music" | "ambient" = "ambient"): AuditionSource => ({
  kind: "playlist",
  playlist: { id, name: id, playlist_type: type } as SoundboardPlaylist,
});
const track = (id: string, over: { volume?: number; generator?: boolean; spotify?: boolean } = {}) =>
  ({
    layer_volume: over.volume ?? 1,
    is_generator: over.generator ?? false,
    sound: sound(id, over.spotify ? { source_type: "spotify" } : {}),
  }) as PlaylistTrackWithSound;

let scope = effectScope();
const audition = () => scope.run(() => useSoundAudition())!;
const sounding = () => made.filter((a) => !a.paused).map((a) => a.url);

beforeEach(() => {
  made = [];
  refuse = false;
  scope = effectScope();
  vi.stubGlobal("Audio", FakeAudio);
  fetchTracks.mockReset();
});
afterEach(() => {
  scope.stop();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("useSoundAudition", () => {
  // Bug: a preview goes through the board, and the triggers think the DM took over the music.
  it("never plays or stops anything on the soundboard", async () => {
    const a = audition();
    await a.toggle("x", [loose("bell")]);
    a.stop();
    expect(sounding()).toEqual([]);
    expect([store.play, store.pause, store.stop, store.stopAll].flatMap((f) => f.mock.calls)).toEqual([]);
  });

  // Bug: two previews at once, or a second press that restarts instead of stopping.
  it("plays one at a time and stops on a second press", async () => {
    const a = audition();
    await a.toggle("x", [loose("bell")]);
    await a.toggle("y", [loose("drum")]);
    expect(sounding()).toEqual(["drum.mp3"]);
    await a.toggle("y", [loose("drum")]);
    expect(sounding()).toEqual([]);
    expect(a.playingKey.value).toBeNull();
  });

  // Bug: a label with several answers only ever lets the first be heard.
  it("moves to the next candidate after a stop", async () => {
    const a = audition();
    const both = [loose("one"), loose("two")];
    for (let press = 0; press < 3; press += 1) await a.toggle("x", both);
    expect(sounding()).toEqual(["two.mp3"]);
    expect(a.playingName.value).toBe("two");
  });

  // Bug: a scene preview fires one-shots, tries Spotify, stacks every layer, or ignores the mix.
  it("loops a scene's first four file layers at their own level under the master volume", async () => {
    fetchTracks.mockResolvedValue([
      track("spot", { spotify: true }),
      track("thunder", { generator: true }),
      track("rain", { volume: 0.4 }),
      track("fire"),
      track("chatter"),
      track("wind"),
      track("fifth"),
    ]);
    await audition().toggle("x", [scene("inn")]);
    expect(sounding()).toEqual(["rain.mp3", "fire.mp3", "chatter.mp3", "wind.mp3"]);
    expect(made[0].volume).toBeCloseTo(0.2);
    expect(made.every((a) => a.loop)).toBe(true);
  });

  // Bug: a music playlist plays all its tracks together.
  it("plays only the first file track of a music playlist, once", async () => {
    fetchTracks.mockResolvedValue([track("spot", { spotify: true }), track("march"), track("reel")]);
    await audition().toggle("x", [scene("war", "music")]);
    expect(sounding()).toEqual(["march.mp3"]);
    expect(made[0].loop).toBe(false);
  });

  // Bug: a Spotify choice has a Listen button that does nothing.
  it("says why a Spotify sound or playlist cannot be heard", async () => {
    fetchTracks.mockResolvedValue([track("spot", { spotify: true })]);
    const a = audition();
    expect(a.blockedReason(loose("s", { source_type: "spotify" }))).toBe("Spotify tracks play from the deck");
    await a.toggle("x", [scene("mix")]);
    expect(a.blockedReason(scene("mix"))).toBe("Spotify tracks play from the deck");
    expect(made).toEqual([]);
    expect(a.loadingKey.value).toBeNull();
  });

  // Bug: the row stays on "Stop" after the browser refused to play.
  it("clears the key when play is refused", async () => {
    refuse = true;
    const a = audition();
    await a.toggle("x", [loose("bell")]);
    await flushPromises();
    expect(a.playingKey.value).toBeNull();
  });

  // Bug: the dialog is closed while tracks load, and music starts with nothing on screen to stop it.
  it.each([
    ["stopped", (a: ReturnType<typeof audition>) => a.stop()],
    ["disposed", () => scope.stop()],
  ])("starts nothing when %s while tracks load", async (_, end) => {
    let arrive: (tracks: PlaylistTrackWithSound[]) => void = () => {};
    fetchTracks.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    const a = audition();
    const pending = a.toggle("x", [scene("inn")]);
    end(a);
    arrive([track("rain")]);
    await pending;
    expect(made).toEqual([]);
    expect(a.playingKey.value).toBeNull();
  });
});
