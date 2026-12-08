import { reactive, ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = reactive({
  activeMusicPlaylist: null as null | {
    playlistId: string;
    playlistName: string;
    trackSoundIds: string[];
    soundNames: Record<string, string>;
    currentIndex: number;
    volume: number;
    effect: string;
  },
  activeAmbientPlaylists: [] as {
    playlistId: string;
    playlistName: string;
    soundIds: string[];
    layerVolumes: Record<string, number>;
    generators: Record<string, boolean>;
    level: number;
    effect: string;
  }[],
  playbackStates: {} as Record<string, { isPlaying: boolean; volume: number }>,
  soundEffects: {} as Record<string, string>,
  stop: vi.fn(),
  setVolume: vi.fn(),
  setEffect: vi.fn(),
  setLayerVolume: vi.fn(),
  fireSceneLayer: vi.fn(),
  setSceneVolume: vi.fn(),
  setSceneEffect: vi.fn(),
  setMusicPlaylistVolume: vi.fn(),
  setMusicPlaylistEffect: vi.fn(),
  stopAmbientPlaylist: vi.fn(),
  stopMusicPlaylist: vi.fn(),
  musicPlaylistNext: vi.fn(),
  musicPlaylistPrev: vi.fn(),
});

interface FakePad {
  pad: { id: string; volume: number; effect: string | null; playlist_id: string | null; launch_mode: null; loop: null; takes: { sound_id: string }[] };
  kind: "sound" | "scene" | "playlist";
  category: "music" | "ambient" | "effects";
}
const pads = ref(new Map<string, FakePad>());
const liveMixes: Record<string, { volume: number; effect: string } | null> = {};
const deck = {
  liveMix: (id: string) => (id in liveMixes ? liveMixes[id] : null),
  keepMix: vi.fn(),
  dispatch: vi.fn(),
};
const sounds = ref([
  { id: "s1", name: "Rain", category: "ambient", file_url: "rain.mp3" },
  { id: "s2", name: "Thunder", category: "effects", file_url: "thunder.mp3" },
  { id: "s4", name: "Lute", category: "music", file_url: "lute.mp3" },
  { id: "s3", name: "Gulls", category: "ambient", file_url: "gulls.mp3" },
]);
const sceneTracks = ref<Map<string, unknown[]> | undefined>(undefined);

vi.mock("@/stores/soundboard", () => ({ useSoundboardStore: () => store }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: ref("c1") }) }));
vi.mock("pinia", async (orig) => ({ ...(await orig<typeof import("pinia")>()), storeToRefs: (s: unknown) => s }));
vi.mock("@/composables/soundboard/useDeck", () => ({ useDeck: () => deck }));
vi.mock("@/composables/soundboard/useDeckResolved", () => ({ useDeckResolved: () => ({ resolved: pads }) }));
vi.mock("@/composables/soundboard/useSounds", () => ({ useSounds: () => ({ data: sounds }) }));
vi.mock("@/composables/soundboard/useAudioThemeTriggers", () => ({
  useActiveAudioTriggers: () => ({
    musicTrigger: ref(null),
    triggerForPlaylist: () => null,
    triggerForSound: () => null,
  }),
}));
const createPlaylist = vi.fn();
const replaceTracks = vi.fn();
vi.mock("@/composables/soundboard/useSoundboardPlaylists", () => ({
  usePlaylists: () => ({ data: ref([{ id: "p0", playlist_type: "ambient" }]) }),
  usePlaylistsTracks: () => ({ byPlaylist: sceneTracks }),
  useCreatePlaylist: () => ({ mutateAsync: createPlaylist }),
  useReplacePlaylistTracks: () => ({ mutateAsync: replaceTracks }),
}));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));

import { intervalWords, useNowPlayingMix } from "./useNowPlayingMix";

function soundPad(id: string, soundId: string, volume = 1, effect: string | null = null): FakePad {
  return {
    pad: { id, volume, effect, playlist_id: null, launch_mode: null, loop: null, takes: [{ sound_id: soundId }] },
    kind: "sound",
    category: "ambient",
  };
}

beforeEach(() => {
  store.activeMusicPlaylist = null;
  store.activeAmbientPlaylists = [];
  store.playbackStates = {};
  store.soundEffects = {};
  pads.value = new Map();
  sceneTracks.value = undefined;
  for (const key of Object.keys(liveMixes)) delete liveMixes[key];
  vi.clearAllMocks();
});

describe("intervalWords", () => {
  it("says seconds under a minute and minutes once both ends reach one", () => {
    expect(intervalWords(20, 40)).toBe("every 20–40 s");
    expect(intervalWords(60, 120)).toBe("every 1–2 min");
    // One end under a minute stays in seconds, or 45 s would read as 1 min.
    expect(intervalWords(45, 90)).toBe("every 45–90 s");
  });
});

describe("useNowPlayingMix rows", () => {
  it("names a loose sound by its category when no pad owns it, and by the pad's mode word when one does", () => {
    store.playbackStates = { s1: { isPlaying: true, volume: 0.5 }, s2: { isPlaying: true, volume: 1 } };
    pads.value = new Map([["pad1", soundPad("pad1", "s1")]]);
    const rows = useNowPlayingMix().rows.value;
    const rain = rows.find((r) => r.key === "sound:s1");
    const thunder = rows.find((r) => r.key === "sound:s2");
    // An ambient sound pad is a toggle that loops by default.
    expect(rain?.meta).toBe("Loops");
    expect(thunder?.meta).toBe("Effects");
    expect(rain?.volume).toBe(0.5);
  });

  it("writes a playlist row's meta as position, count and track", () => {
    store.activeMusicPlaylist = {
      playlistId: "pl", playlistName: "Harbour", trackSoundIds: ["a", "b", "c"], soundNames: { a: "Sea shanty", b: "x", c: "y" },
      currentIndex: 0, volume: 0.8, effect: "none",
    };
    const row = useNowPlayingMix().rows.value[0];
    expect(row.meta).toBe("Playlist · 1 of 3 · Sea shanty");
    row.setVolume(0.3);
    expect(store.setMusicPlaylistVolume).toHaveBeenCalledWith(0.3);
  });

  it("gives a scene its layers, with interval words on a random one and a loop word on the rest", () => {
    store.activeAmbientPlaylists = [
      { playlistId: "sc", playlistName: "Docks", soundIds: ["s1", "s3"], layerVolumes: { s1: 0.7, s3: 1 }, generators: { s3: true }, level: 1, effect: "none" },
    ];
    sceneTracks.value = new Map([
      ["sc", [
        { sound_id: "s1", sound: { name: "Rain" }, min_interval_s: 20, max_interval_s: 60 },
        { sound_id: "s3", sound: { name: "Gulls" }, min_interval_s: 20, max_interval_s: 40 },
      ]],
    ]);
    const scene = useNowPlayingMix().rows.value[0];
    expect(scene.meta).toBe("Scene");
    expect(scene.layers.map((l) => l.meta)).toEqual(["Layer · loops", "Fires every 20–40 s"]);
    expect(scene.layers[0].random).toBe(false);
  });

  it("fires only the layer asked, and moves only that layer's fader", () => {
    store.activeAmbientPlaylists = [
      { playlistId: "sc", playlistName: "Docks", soundIds: ["s1", "s3"], layerVolumes: { s1: 1, s3: 1 }, generators: { s3: true }, level: 1, effect: "none" },
    ];
    const layers = useNowPlayingMix().rows.value[0].layers;
    layers[1].fire();
    expect(store.fireSceneLayer).toHaveBeenCalledTimes(1);
    expect(store.fireSceneLayer).toHaveBeenCalledWith("s3");
    layers[0].setLevel(0.4);
    expect(store.setLayerVolume).toHaveBeenCalledWith("s1", 0.4);
  });
});

describe("useNowPlayingMix Keep", () => {
  it("offers Keep only when the live value differs from the pad's saved one", () => {
    store.playbackStates = { s1: { isPlaying: true, volume: 0.5 } };
    pads.value = new Map([["pad1", soundPad("pad1", "s1", 1, null)]]);
    liveMixes.pad1 = { volume: 1, effect: "none" };
    expect(useNowPlayingMix().rows.value[0].keep).toBeNull();
    liveMixes.pad1 = { volume: 0.5, effect: "none" };
    const keep = useNowPlayingMix().rows.value[0].keep;
    expect(keep).not.toBeNull();
    keep?.();
    expect(deck.keepMix).toHaveBeenCalledWith("pad1");
  });

  it("offers no Keep for a sound that belongs to no pad, however far it is turned", () => {
    store.playbackStates = { s2: { isPlaying: true, volume: 0.1 } };
    expect(useNowPlayingMix().rows.value[0].keep).toBeNull();
  });

  it("changes the live mix without writing the pad", () => {
    store.playbackStates = { s1: { isPlaying: true, volume: 1 } };
    pads.value = new Map([["pad1", soundPad("pad1", "s1")]]);
    const row = useNowPlayingMix().rows.value[0];
    row.setVolume(0.2);
    row.setEffect("cave");
    expect(store.setVolume).toHaveBeenCalledWith("s1", 0.2);
    expect(store.setEffect).toHaveBeenCalledWith("s1", "rain.mp3", "cave", "ambient");
    expect(deck.keepMix).not.toHaveBeenCalled();
  });
});

describe("useNowPlayingMix save as scene", () => {
  it("is unavailable while only music is audible", () => {
    store.activeMusicPlaylist = {
      playlistId: "pl", playlistName: "Harbour", trackSoundIds: ["a"], soundNames: { a: "x" }, currentIndex: 0, volume: 1, effect: "none",
    };
    expect(useNowPlayingMix().canSaveScene.value).toBe(false);
  });

  it("does not fold a loose music sound into the scene, since a scene is not music", () => {
    store.playbackStates = { s4: { isPlaying: true, volume: 1 } };
    expect(useNowPlayingMix().canSaveScene.value).toBe(false);
  });

  it("saves loose sounds and loop layers at their current levels, leaving random layers out", async () => {
    store.playbackStates = { s2: { isPlaying: true, volume: 0.4 } };
    store.activeAmbientPlaylists = [
      { playlistId: "sc", playlistName: "Docks", soundIds: ["s1", "s3"], layerVolumes: { s1: 0.5, s3: 1 }, generators: { s3: true }, level: 0.5, effect: "none" },
    ];
    createPlaylist.mockResolvedValue({ id: "new" });
    await useNowPlayingMix().saveAsScene();
    expect(createPlaylist).toHaveBeenCalledWith(expect.objectContaining({ name: "Scene 2", playlist_type: "ambient" }));
    expect(replaceTracks).toHaveBeenCalledWith({
      playlistId: "new",
      tracks: [
        { soundId: "s2", layer: { layer_volume: 0.4 } },
        { soundId: "s1", layer: { layer_volume: 0.25 } },
      ],
    });
  });
});
