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

const openGenerator = vi.fn();
const campaign = vi.hoisted(() => ({ canGenerate: true }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => campaign }));
vi.mock("@/composables/ask/useOpenGenerator", () => ({ useOpenGenerator: () => ({ open: openGenerator }) }));

function mountPanel(extra: { focusSoundId?: string | null; canDrag?: boolean; locked?: boolean; targetLabel?: string | null } = {}) {
  return mount(DeckLibraryPanel, {
    props: { usedSoundIds: new Set(["a"]), usedPlaylistIds: new Set<string>(), locked: false, targetLabel: null, ...extra },
    global: { stubs: { PlaylistEditorDialog: true, SoundEditDialog: true, PaywallModal: true, StarterScenesCard: true } },
  });
}

beforeEach(() => {
  openGenerator.mockClear();
  campaign.canGenerate = true;
  setActivePinia(createPinia());
  sounds.value = [sound("a", "Door slam"), sound("b", "Thunder", { category: "ambient" })];
});

describe("DeckLibraryPanel", () => {
  it("emits place with the row's placement from the + button", async () => {
    // Bug: the + placing the wrong row, or nothing.
    const w = mountPanel();
    await w.find("button[aria-label='Put Thunder on the deck']").trigger("click");
    expect(w.emitted("place")).toEqual([[{ kind: "sound", id: "b" }]]);
  });

  it("locked: the + is disabled and nothing is draggable, but preview and edit stay", async () => {
    // Bug: a locked deck still accepting an add by + or by drag.
    const w = mountPanel({ locked: true });
    const add = w.find("button[aria-label='Put Door slam on the deck']");
    expect(add.attributes("disabled")).toBeDefined();
    await add.trigger("click");
    expect(w.emitted("place")).toBeUndefined();
    expect(w.find("li").attributes("draggable")).toBe("false");
    expect(w.find("button[aria-label='Edit Door slam']").attributes("disabled")).toBeUndefined();
    expect(w.find("button[aria-label='Preview Door slam']").attributes("disabled")).toBeUndefined();
  });

  it("unlocked on a desktop: rows drag with the sound drag type", async () => {
    const setData = vi.fn();
    const w = mountPanel();
    expect(w.find("li").attributes("draggable")).toBe("true");
    await w.find("li").trigger("dragstart", { dataTransfer: { setData, effectAllowed: "" } });
    expect(setData).toHaveBeenCalledWith("application/x-grimoire-sound", "a");
  });

  it("on a phone the + says Put here with a slot selected, Add without, and names the slot", () => {
    // Bug: the phone sheet giving no hint which slot a tap fills.
    const filling = mountPanel({ canDrag: false, targetLabel: "Music, row 4" });
    expect(filling.find("button[aria-label='Put Door slam on the deck']").text()).toBe("Put here");
    expect(filling.text()).toContain("Filling Music, row 4. Pick a sound to put it there.");
    const free = mountPanel({ canDrag: false });
    expect(free.find("button[aria-label='Put Door slam on the deck']").text()).toBe("Add");
    expect(free.text()).not.toContain("Filling");
  });

  it("marks what is already on the page", () => {
    expect(mountPanel().findAll("li")[0]?.text()).toContain("on this page");
    expect(mountPanel().findAll("li")[1]?.text()).not.toContain("on this page");
  });

  it("the kind chips filter: Tracks shows a music sound and not an effect", async () => {
    // Bug: a chip that changed the store but not the list.
    sounds.value = [sound("a", "Door slam"), sound("m", "Battle song", { category: "music" })];
    const w = mountPanel();
    await w.findAll("button").find((b) => b.text() === "Tracks")?.trigger("click");
    expect(w.text()).toContain("Battle song");
    expect(w.text()).not.toContain("Door slam");
    expect(useSoundboardUiStore().soundboardLibraryKind).toBe("music");
  });

  it("filters by the shared search query, and Clear appears only while a filter is active", async () => {
    const w = mountPanel();
    const ui = useSoundboardUiStore();
    expect(w.findAll("button").some((b) => b.text() === "Clear")).toBe(false);
    ui.soundboardSearchQuery = "thun";
    await w.vm.$nextTick();
    expect(w.findAll("li")).toHaveLength(1);
    expect(w.text()).toContain("Thunder");
    expect(w.findAll("button").some((b) => b.text() === "Clear")).toBe(true);
  });

  it("puts a recent sound under New, highlighted, and not again below", () => {
    // Bug: a track the Familiar just made buried in the A to Z list, or listed twice.
    sounds.value = [sound("a", "Door slam"), sound("n", "Fresh track", { category: "music", created_at: new Date().toISOString() })];
    const w = mountPanel();
    const sections = w.findAll("section");
    expect(sections[0]?.text()).toContain("Fresh track");
    expect(sections[0]?.find("li").classes()).toContain("bg-primary/10");
    expect(sections[1]?.text()).toContain("Door slam");
    expect(w.text().match(/Fresh track/g)).toHaveLength(1);
  });

  it("opens the sound editor from a sound row", async () => {
    // Bug: after the deck redesign only scenes and playlists had Edit, so a sound could not be renamed or retyped.
    const w = mountPanel();
    await w.find("li").find("button[aria-label='Edit Door slam']").trigger("click");
    expect(w.findComponent({ name: "SoundEditDialog" }).props("sound")).toMatchObject({ id: "a", name: "Door slam" });
    expect(w.emitted("place")).toBeUndefined();
  });

  it("opens the Familiar's track card from Compose a track", async () => {
    await mountPanel().findAll("button").find((b) => b.text() === "Compose a track")?.trigger("click");
    expect(openGenerator).toHaveBeenCalledWith("music_track");
  });

  it("offers no composing where the campaign has AI off, in the button or the empty line", () => {
    // Bug: a DM at No AI pressing through to an AI card.
    campaign.canGenerate = false;
    sounds.value = [];
    useSoundboardUiStore().soundboardLibraryKind = "music";
    const w = mountPanel();
    expect(w.text()).toContain("No tracks yet. Add one.");
    expect(w.text()).not.toContain("compose");
    expect(w.text()).not.toContain("Compose a track");
  });

  it("brings a focused sound into view: past a kind filter hiding it, marked", async () => {
    // Bug caught: a track the Familiar made landed somewhere in the library and the DM could not find it, and a
    // filter left on from before hid it altogether.
    const ui = useSoundboardUiStore();
    ui.soundboardLibraryKind = "effects";
    const w = mountPanel({ focusSoundId: "b" });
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
    const w = mountPanel({ focusSoundId: "c" });
    await w.vm.$nextTick();
    expect(w.emitted("focused")).toBeUndefined();
    sounds.value = [...sounds.value, sound("c", "Ghost choir", { category: "music" })];
    await w.vm.$nextTick();
    expect(w.emitted("focused")).toHaveLength(1);
    expect(ui.soundboardSearchQuery).toBe("ghost");
  });

  it("does not tell a phone to drag, which it cannot", () => {
    expect(mountPanel({ canDrag: false }).text()).not.toMatch(/drag/i);
    expect(mountPanel().text()).toMatch(/drag/i);
  });
});
