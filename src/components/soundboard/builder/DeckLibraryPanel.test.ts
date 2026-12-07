import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Sound } from "@/types/sound.types";
import DeckLibraryPanel from "./DeckLibraryPanel.vue";
import { useSoundboardUiStore } from "@/stores/ui/soundboard";

const sounds = ref<Sound[]>([]);

vi.mock("@/composables/soundboard/useSounds", () => ({ useSounds: () => ({ data: sounds }) }));
vi.mock("@/composables/soundboard/useSoundboardPlaylists", () => ({
  usePlaylists: () => ({ data: ref([]) }),
  usePlaylistsTracks: () => ({ byPlaylist: ref(new Map()) }),
  useFetchPlaylistTracks: () => vi.fn(),
}));
vi.mock("@/composables/soundboard/useSoundPlayback", () => ({
  useAudibleCheck: () => () => false,
  useSoundToggle: () => vi.fn(),
}));
vi.mock("@/composables/billing/useQuota", () => ({ useQuota: () => ({ canCreate: ref(true) }) }));
vi.mock("@/stores/soundboard", () => ({ useSoundboardStore: () => ({ isPlaylistActive: () => false }) }));

function sound(id: string, name: string, over: Partial<Sound> = {}): Sound {
  return {
    id, user_id: "u", campaign_id: "c", name, category: "effects", source_type: "upload",
    file_url: "https://example.test/a.mp3", storage_path: null, library_id: null, tags: [],
    attribution: null, attribution_url: null, thumbnail_url: null, artist: null, gain_trim: 1,
    created_at: "", updated_at: "", ...over,
  };
}

function mountPanel(canPlace: boolean, extra: { focusSoundId?: string | null; canDrag?: boolean } = {}) {
  return mount(DeckLibraryPanel, {
    props: { usedSoundIds: new Set(["a"]), usedPlaylistIds: new Set<string>(), canPlace, ...extra },
    global: { stubs: { PlaylistEditorDialog: true, SoundEditDialog: true, PaywallModal: true, StarterScenesCard: true } },
  });
}

beforeEach(() => {
  setActivePinia(createPinia());
  sounds.value = [sound("a", "Door slam"), sound("b", "Thunder", { category: "ambient" })];
});

describe("DeckLibraryPanel", () => {
  it("places on click only when an empty slot is selected", async () => {
    // Bug: a click with no slot selected would emit a place with nowhere to put it.
    const off = mountPanel(false);
    await off.find("li").trigger("click");
    expect(off.emitted("place")).toBeUndefined();

    const on = mountPanel(true);
    await on.find("li").trigger("click");
    expect(on.emitted("place")).toEqual([[{ kind: "sound", id: "a" }]]);
  });

  it("marks what is already on the page", () => {
    expect(mountPanel(false).findAll("li")[0]?.text()).toContain("on this page");
    expect(mountPanel(false).findAll("li")[1]?.text()).not.toContain("on this page");
  });

  it("drags a sound with the sound drag type", async () => {
    const setData = vi.fn();
    await mountPanel(false).find("li").trigger("dragstart", { dataTransfer: { setData, effectAllowed: "" } });
    expect(setData).toHaveBeenCalledWith("application/x-grimoire-sound", "a");
  });

  it("filters the list by the shared search query and category", async () => {
    const w = mountPanel(false);
    const ui = useSoundboardUiStore();
    ui.soundboardSearchQuery = "thun";
    await w.vm.$nextTick();
    expect(w.findAll("li")).toHaveLength(1);
    expect(w.text()).toContain("Thunder");
    ui.resetSoundboardFilters();
    ui.soundboardFilterCategory = "effects";
    await w.vm.$nextTick();
    expect(w.text()).toContain("Door slam");
    expect(w.text()).not.toContain("Thunder");
  });

  it("opens the sound editor from a sound row", async () => {
    // Bug: after the deck redesign only scenes and playlists had Edit, so a sound could not be renamed or retyped.
    const w = mountPanel(false);
    await w.find("li").find("button[aria-label='Edit Door slam']").trigger("click");
    expect(w.findComponent({ name: "SoundEditDialog" }).props("sound")).toMatchObject({ id: "a", name: "Door slam" });
    expect(w.emitted("place")).toBeUndefined();
  });

  it("brings a focused sound into view: its list, past any filter hiding it, marked", async () => {
    // Bug caught: a track the Familiar made landed somewhere in the library and the DM could not find it, and a
    // filter left on from before hid it altogether.
    const ui = useSoundboardUiStore();
    ui.soundboardFilterCategory = "effects";
    const w = mountPanel(false, { focusSoundId: "b" });
    await w.vm.$nextTick();
    expect(ui.soundboardHasActiveFilters).toBe(false);
    const marked = w.findAll("li").filter((li) => li.attributes("aria-current") === "true");
    expect(marked.map((li) => li.text())).toEqual([expect.stringContaining("Thunder")]);
    expect(w.emitted("focused")).toHaveLength(1);
  });

  it("waits for a focused sound still loading, and keeps a filter that does not hide it", async () => {
    // Bug caught: the board refetches the new track a moment after the link lands; focusing before it arrived lost it.
    const ui = useSoundboardUiStore();
    ui.soundboardSearchQuery = "ghost";
    const w = mountPanel(false, { focusSoundId: "c" });
    await w.vm.$nextTick();
    expect(w.emitted("focused")).toBeUndefined();
    sounds.value = [...sounds.value, sound("c", "Ghost choir", { category: "music" })];
    await w.vm.$nextTick();
    expect(w.emitted("focused")).toHaveLength(1);
    expect(ui.soundboardSearchQuery).toBe("ghost");
  });

  it("does not tell a phone to drag, which it cannot", () => {
    expect(mountPanel(false, { canDrag: false }).text()).not.toMatch(/drag/i);
    expect(mountPanel(false).text()).toMatch(/drag/i);
  });
});
