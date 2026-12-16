import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { computed, reactive, ref } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SoundboardPadWithTakes, SoundboardPage } from "@/types/sound.types";
import type { DeckPadInfo } from "@/composables/soundboard/useDeck";
import { useSoundboardUiStore } from "@/stores/ui/soundboard";
import SoundboardView from "./SoundboardView.vue";

const PAD = "application/x-grimoire-pad";
const SOUND = "application/x-grimoire-sound";
const PLAYLIST = "application/x-grimoire-playlist";

function page(id: string, sort: number): SoundboardPage {
  return { id, campaign_id: "c1", user_id: "u1", name: id, sort_order: sort, lanes: [], created_at: "", updated_at: "" };
}
function pad(id: string, pageId: string, lane: number, row: number, over: Partial<SoundboardPadWithTakes> = {}): SoundboardPadWithTakes {
  return {
    id, campaign_id: "c1", user_id: "u1", page_id: pageId, lane, grid_row: row, playlist_id: null, name: null,
    launch_mode: null, loop: null, volume: 0.7, effect: null, fade_in_ms: null, fade_out_ms: null, vary: false, velocity: false,
    repeat_ms: 500, created_at: "", updated_at: "", takes: [], ...over,
  };
}

const pages = ref<SoundboardPage[]>([]);
const pagesReady = ref(true);
const soundRows = ref<{ id: string }[]>([{ id: "s1" }]);
const padRows = ref<SoundboardPadWithTakes[]>([]);
const kinds = ref<Record<string, "sound" | "scene" | "playlist">>({});
const route = reactive<{ query: Record<string, string> }>({ query: {} });
const createPad = vi.fn();
const movePad = vi.fn();
const addTake = vi.fn();
const createPage = vi.fn();
const toastError = vi.fn();
const replace = vi.fn();
const playlists = ref<{ players_can_listen: boolean; playlist_type: "music" | "scene" }[]>([]);
// The controller owns the lock (its rules are tested in useDeck.test.ts); here it is a ref the view reads and a lock
// action that sets it.
const deckLocked = ref(false);
const dispatch = vi.fn((action: { type: string; locked?: boolean }) => {
  if (action.type === "lock" && action.locked !== undefined) deckLocked.value = action.locked;
});
const editRequest = ref<{ padId: string } | null>(null);
const hotkeys = vi.hoisted(() => ({ calls: [] as Array<[unknown, { enabled?: () => boolean }]> }));

vi.mock("vue-router", () => ({ useRoute: () => route, useRouter: () => ({ replace }) }));
// Wide (lg and up) by default; a test sets it false for the phone and tablet sheets.
const screen = vi.hoisted(() => ({ wide: true }));
vi.mock("@/composables/useBreakpoint", () => ({ useAbove: () => ref(screen.wide), useBelow: () => ref(!screen.wide) }));
vi.mock("@/composables/useHotkeys", () => ({
  useHotkeys: (bindings: unknown, opts: { enabled?: () => boolean }) => hotkeys.calls.push([bindings, opts]),
}));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: toastError, fromError: (_e: unknown, f: string) => f }) }));
vi.mock("@/composables/billing/useQuota", () => ({ useQuota: () => ({ canCreate: ref(true) }) }));
vi.mock("@/composables/soundboard/useSounds", () => ({ useSounds: () => ({ data: soundRows, isPending: ref(false) }) }));
vi.mock("@/composables/soundboard/useSoundboardPlaylists", () => ({ usePlaylists: () => ({ data: playlists }) }));
vi.mock("@/composables/soundboard/useSoundboardPages", () => ({
  useSoundboardPages: () => ({ data: pages, isSuccess: pagesReady }),
  useCreateSoundboardPage: () => ({ mutate: createPage }),
}));
vi.mock("@/composables/soundboard/useDeckPads", () => ({
  useDeckPads: () => ({ data: padRows, isPending: ref(false) }),
  useCreatePad: () => ({ mutate: createPad }),
  useMovePad: () => ({ mutate: movePad }),
  useAddTake: () => ({ mutate: addTake }),
}));
vi.mock("@/composables/soundboard/useDeck", async () => {
  const { useSoundboardUiStore: useUi } = await import("@/stores/ui/soundboard");
  return {
    useDeck: () => {
      const ui = useUi();
      const activePageId = computed(() => ui.soundboardActivePage ?? pages.value[0]?.id ?? null);
      return {
        snapshot: computed(() => ({
          pages: [], pageIndex: 0, lanes: [], rows: 1, cells: [], tool: "play", lockedTool: "play",
          hush: false, paused: false, audibleCount: 0, masterVolume: 1, locked: deckLocked.value,
        })),
        locked: computed(() => deckLocked.value),
        dispatch,
        editRequest,
        clearEditRequest: vi.fn(),
        pagePads: computed<DeckPadInfo[]>(() =>
          padRows.value
            .filter((p) => p.page_id === activePageId.value)
            .map((p) => ({ pad: p, kind: kinds.value[p.id] ?? "sound", category: "effects", playlist: null, sounds: [] })),
        ),
        activePageId,
      };
    },
  };
});
vi.mock("@/stores/spotify", () => ({ useSpotifyStore: () => ({ isEnabled: false, initSDK: vi.fn() }) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ isDM: true }) }));
vi.mock("@/stores/campaign", async () => {
  const { defineStore } = await import("pinia");
  return { useCampaignStore: defineStore("campaign-test", () => ({ activeCampaignId: ref<string | null>("c1") })) };
});

const STUB_NAMES = [
  "ManualHelpLink", "AppButton", "BrandIcon", "SkeletonBlock", "EmptyState", "StarterScenesCard", "AudioFormatNotice",
  "SpotifyErrorBanner", "DeckNowChips", "DeckGrid", "DeckMixerPopover", "DeckToolStrip", "DeckTransport", "NowPlayingMix",
  "MobileSheet", "SegmentedControl", "SoundboardPageTabs", "SoundboardPagePicker", "DeckLibraryPanel", "LaneEditor",
  "PadQuickPopover", "PadHoldSheet", "PadSettingsDialog",
];

// Every mount watches the same module-level refs, so one left alive would answer the next test's changes.
const mounted: VueWrapper[] = [];
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()));

function mountView(extraStubs: Record<string, unknown> = {}, attach = false) {
  const wrapper = mount(SoundboardView, {
    ...(attach ? { attachTo: document.body } : {}),
    global: {
      stubs: {
        ...Object.fromEntries(STUB_NAMES.map((n) => [n, true])),
        ListPageLayout: { template: '<div><slot name="actions" /><slot /></div>' },
        ...extraStubs,
      },
    },
  });
  mounted.push(wrapper);
  return wrapper;
}

describe("the Build your deck invitation", () => {
  // Bug caught: the phone strip's invitation lost with its strip, or shown over a deck that already has pads.
  it("shows with sounds and no pads, and not with pads", () => {
    padRows.value = [];
    expect(mountView().find("[data-testid='deck-invite']").text()).toContain("Pin sounds to your deck to play them from any page.");
    padRows.value = [pad("p", "pg-a", 0, 0)];
    expect(mountView().find("[data-testid='deck-invite']").exists()).toBe(false);
  });

  // Bug caught: the invitation stacked on day one's "No sounds yet", which already leads.
  it("is absent with no sounds, where the day-one state leads", () => {
    padRows.value = [];
    soundRows.value = [];
    expect(mountView().find("[data-testid='deck-invite']").exists()).toBe(false);
  });
});

const grid = (w: VueWrapper) => w.findComponent({ name: "DeckGrid" });
const drop = (w: VueWrapper, lane: number, row: number, data: Record<string, string>) =>
  grid(w).vm.$emit("drop", { lane, row, event: { dataTransfer: { getData: (t: string) => data[t] ?? "" } } });

beforeEach(() => {
  setActivePinia(createPinia());
  pages.value = [page("pg-a", 0), page("pg-b", 1)];
  pagesReady.value = true;
  padRows.value = [
    pad("sound-pad", "pg-a", 0, 0, { takes: [{ id: "t1", pad_id: "sound-pad", sound_id: "s-have", position: 0, created_at: "", updated_at: "" }] }),
    pad("scene-pad", "pg-a", 1, 0, { playlist_id: "pl-scene" }),
    pad("b-pad", "pg-b", 2, 0),
  ];
  kinds.value = { "scene-pad": "scene" };
  soundRows.value = [{ id: "s1" }];
  route.query = {};
  screen.wide = true;
  playlists.value = [];
  deckLocked.value = false;
  editRequest.value = null;
  hotkeys.calls.length = 0;
  for (const m of [createPad, movePad, addTake, createPage, toastError, replace]) m.mockReset();
  dispatch.mockClear();
});

describe("the Songs button", () => {
  const songsButton = (w: VueWrapper) => w.findAllComponents({ name: "AppButton" }).find((b) => b.attributes("href") === "/songs");

  it("opens the Songs page once a music playlist is shared with players", () => {
    playlists.value = [{ players_can_listen: true, playlist_type: "music" }];
    expect(songsButton(mountView())).toBeDefined();
  });

  it("is absent while nothing is shared, so it never opens an empty page", () => {
    playlists.value = [{ players_can_listen: false, playlist_type: "music" }];
    expect(songsButton(mountView())).toBeUndefined();
  });
});

describe("dropping on a slot", () => {
  it("creates a sound pad with that take when the slot is empty", () => {
    const w = mountView();
    drop(w, 3, 0, { [SOUND]: "s-new" });
    expect(createPad).toHaveBeenCalledOnce();
    expect(createPad.mock.calls[0]?.[0]).toEqual({ pad: { page_id: "pg-a", lane: 3, grid_row: 0 }, soundIds: ["s-new"] });
  });

  it("adds a take, not a new pad, when the slot holds a sound pad", () => {
    const w = mountView();
    drop(w, 0, 0, { [SOUND]: "s-new" });
    expect(addTake.mock.calls[0]?.[0]).toEqual({ padId: "sound-pad", soundId: "s-new" });
    expect(createPad).not.toHaveBeenCalled();
  });

  it("ignores a sound that is already a take of that pad", () => {
    const w = mountView();
    drop(w, 0, 0, { [SOUND]: "s-have" });
    expect(addTake).not.toHaveBeenCalled();
    expect(toastError).not.toHaveBeenCalled();
  });

  it("refuses a sound dropped on a scene pad and writes nothing", () => {
    const w = mountView();
    drop(w, 1, 0, { [SOUND]: "s-new" });
    expect(toastError).toHaveBeenCalledWith("That slot holds a scene; drop on an empty slot");
    expect(createPad).not.toHaveBeenCalled();
    expect(addTake).not.toHaveBeenCalled();
  });

  it("creates a playlist pad on an empty slot and refuses an occupied one", () => {
    const w = mountView();
    drop(w, 4, 0, { [PLAYLIST]: "pl-1" });
    expect(createPad.mock.calls[0]?.[0]).toEqual({ pad: { page_id: "pg-a", lane: 4, grid_row: 0, playlist_id: "pl-1" } });
    createPad.mockReset();
    drop(w, 0, 0, { [PLAYLIST]: "pl-1" });
    expect(createPad).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalled();
  });

  it("moves a dropped pad onto the slot (the RPC swaps), and ignores a drop on its own slot", () => {
    const w = mountView();
    drop(w, 5, 2, { [PAD]: "sound-pad" });
    expect(movePad.mock.calls[0]?.[0]).toEqual({ padId: "sound-pad", pageId: "pg-a", lane: 5, row: 2 });
    movePad.mockReset();
    drop(w, 0, 0, { [PAD]: "sound-pad" });
    expect(movePad).not.toHaveBeenCalled();
  });
});

describe("dropping a pad on a page tab", () => {
  it("lands in the first free row of the pad's own lane on that page", () => {
    padRows.value = [...padRows.value, pad("b-0", "pg-b", 1, 0), pad("b-1", "pg-b", 1, 1)];
    const w = mountView();
    w.findComponent({ name: "SoundboardPageTabs" }).vm.$emit("padDrop", { pageId: "pg-b", padId: "scene-pad" });
    expect(movePad.mock.calls[0]?.[0]).toEqual({ padId: "scene-pad", pageId: "pg-b", lane: 1, row: 2 });
  });

  it("does nothing for a pad dropped on its own page", () => {
    const w = mountView();
    w.findComponent({ name: "SoundboardPageTabs" }).vm.$emit("padDrop", { pageId: "pg-a", padId: "sound-pad" });
    expect(movePad).not.toHaveBeenCalled();
  });
});

describe("a row's +", () => {
  const library = (w: VueWrapper) => w.findComponent({ name: "DeckLibraryPanel" });

  it("fills the empty slot the DM picked, and names it as the target", async () => {
    const w = mountView();
    grid(w).vm.$emit("select", { lane: 6, row: 1, padId: null });
    await w.vm.$nextTick();
    expect(library(w).props("targetLabel")).toBe("Lane 7, row 2");
    library(w).vm.$emit("place", { kind: "sound", id: "s-new" });
    expect(createPad.mock.calls[0]?.[0]).toEqual({ pad: { page_id: "pg-a", lane: 6, grid_row: 1 }, soundIds: ["s-new"] });
  });

  it("with no slot picked, goes to the page's next free slot, row by row from the left", () => {
    // pg-a holds lanes 0 and 1 of row 0, so the next free slot is lane 2 of row 0 (not lane 0 of row 1).
    const w = mountView();
    library(w).vm.$emit("place", { kind: "playlist", id: "pl-1" });
    expect(createPad.mock.calls[0]?.[0]).toEqual({ pad: { page_id: "pg-a", lane: 2, grid_row: 0, playlist_id: "pl-1" } });
  });

  it("does not drop onto a picked slot that has since been filled", async () => {
    const w = mountView();
    grid(w).vm.$emit("select", { lane: 2, row: 0, padId: null });
    await w.vm.$nextTick();
    padRows.value = [...padRows.value, pad("new", "pg-a", 2, 0)];
    await w.vm.$nextTick();
    library(w).vm.$emit("place", { kind: "sound", id: "s-new" });
    expect(createPad.mock.calls[0]?.[0]).toEqual({ pad: { page_id: "pg-a", lane: 3, grid_row: 0 }, soundIds: ["s-new"] });
  });
});

describe("the lock", () => {
  const lockButton = (w: VueWrapper) => w.findAllComponents({ name: "AppButton" }).find((b) => b.attributes("data-deck-lock") !== undefined);

  it("frames the deck by its state, and the header button flips it", async () => {
    const w = mountView();
    expect(w.find("[data-deck-frame]").attributes("data-deck-frame")).toBe("editing");
    expect(grid(w).props("editing")).toBe(true);
    lockButton(w)?.vm.$emit("click");
    await w.vm.$nextTick();
    expect(dispatch).toHaveBeenCalledWith({ type: "lock", locked: true });
    expect(w.find("[data-deck-frame]").attributes("data-deck-frame")).toBe("locked");
    expect(grid(w).props("editing")).toBe(false);
  });

  it("refuses every layout change while locked: drop, move, page-tab drop, place, lane edit", async () => {
    deckLocked.value = true;
    const w = mountView();
    drop(w, 3, 0, { [SOUND]: "s-new" });
    drop(w, 0, 0, { [SOUND]: "s-new" });
    drop(w, 5, 2, { [PAD]: "sound-pad" });
    w.findComponent({ name: "SoundboardPageTabs" }).vm.$emit("padDrop", { pageId: "pg-b", padId: "scene-pad" });
    w.findComponent({ name: "DeckLibraryPanel" }).vm.$emit("place", { kind: "sound", id: "s-new" });
    grid(w).vm.$emit("laneActivate", 2);
    grid(w).vm.$emit("select", { lane: 6, row: 1, padId: null });
    await w.vm.$nextTick();
    expect(createPad).not.toHaveBeenCalled();
    expect(addTake).not.toHaveBeenCalled();
    expect(movePad).not.toHaveBeenCalled();
    expect(w.findComponent({ name: "LaneEditor" }).exists()).toBe(false);
    expect(w.findComponent({ name: "DeckLibraryPanel" }).props("targetLabel")).toBeNull();
  });

  it("opens no lane sheet on a phone while locked", async () => {
    screen.wide = false;
    deckLocked.value = true;
    const MobileSheet = { name: "MobileSheet", props: ["open", "title", "showUntil"], template: "<div><slot /></div>" };
    const w = mountView({ MobileSheet });
    grid(w).vm.$emit("laneActivate", 2);
    await w.vm.$nextTick();
    const laneSheet = w.findAllComponents({ name: "MobileSheet" }).find((sheet) => sheet.props("title") === "Lane");
    expect(laneSheet?.props("open")).toBe(false);
  });

  it("puts the quick editor and the picked slot away when the deck locks", async () => {
    const w = mountView();
    grid(w).vm.$emit("edit", { padId: "sound-pad", anchor: document.body });
    await w.vm.$nextTick();
    expect(w.findComponent({ name: "PadQuickPopover" }).exists()).toBe(true);
    deckLocked.value = true;
    await w.vm.$nextTick();
    expect(w.findComponent({ name: "PadQuickPopover" }).exists()).toBe(false);
  });

  it("binds Space (pause all) only while the deck is locked", () => {
    mountView();
    const enabled = hotkeys.calls[0]?.[1].enabled;
    expect(enabled?.()).toBe(false);
    deckLocked.value = true;
    expect(enabled?.()).toBe(true);
  });
});

describe("the quick editor and the hold sheet", () => {
  it("opens the quill's editor beside that pad on a wide screen", async () => {
    const w = mountView();
    grid(w).vm.$emit("edit", { padId: "scene-pad", anchor: document.body });
    await w.vm.$nextTick();
    const popover = w.findComponent({ name: "PadQuickPopover" });
    expect(popover.props("padId")).toBe("scene-pad");
    expect(popover.props("anchor")).toBe(document.body);
  });

  it("a hold opens the sheet, narrowed while locked and whole while editing", async () => {
    deckLocked.value = true;
    const w = mountView();
    grid(w).vm.$emit("hold", { lane: 0, row: 0, padId: "sound-pad" });
    await w.vm.$nextTick();
    expect(w.findComponent({ name: "PadHoldSheet" }).props("limited")).toBe(true);
    deckLocked.value = false;
    await w.vm.$nextTick();
    expect(w.findComponent({ name: "PadHoldSheet" }).props("limited")).toBe(false);
  });

  it("Takes, fades, name… swaps the quick editor for the full settings", async () => {
    const w = mountView();
    grid(w).vm.$emit("edit", { padId: "sound-pad", anchor: document.body });
    await w.vm.$nextTick();
    w.findComponent({ name: "PadQuickPopover" }).vm.$emit("more");
    // The dialog is loaded on demand: wait for its chunk, then for it to render.
    await vi.dynamicImportSettled();
    await flushPromises();
    expect(w.findComponent({ name: "PadQuickPopover" }).exists()).toBe(false);
    // An async component's stub is not found by name; its element is.
    expect(w.find("pad-settings-dialog-stub").attributes("pad-id")).toBe("sound-pad");
  });

  it("closes an editor whose pad was removed", async () => {
    const w = mountView();
    grid(w).vm.$emit("edit", { padId: "scene-pad", anchor: document.body });
    await w.vm.$nextTick();
    padRows.value = padRows.value.filter((p) => p.id !== "scene-pad");
    await w.vm.$nextTick();
    expect(w.findComponent({ name: "PadQuickPopover" }).exists()).toBe(false);
  });
});

describe("tap to place on a phone", () => {
  // A sheet that draws its contents, so the library inside it can be reached.
  const MobileSheet = { name: "MobileSheet", props: ["open", "title", "showUntil"], template: "<div><slot /></div>" };
  const librarySheet = (w: VueWrapper) =>
    w.findAllComponents({ name: "MobileSheet" }).find((sheet) => sheet.props("title") === "Library");

  it("opens the library on an empty slot tapped, and a row tapped there fills that slot", async () => {
    // Drag and drop is the only other way onto a slot, and a phone has no drag.
    screen.wide = false;
    const w = mountView({ MobileSheet });
    expect(librarySheet(w)?.props("open")).toBe(false);
    grid(w).vm.$emit("select", { lane: 3, row: 1, padId: null });
    await w.vm.$nextTick();
    expect(librarySheet(w)?.props("open")).toBe(true);
    librarySheet(w)?.findComponent({ name: "DeckLibraryPanel" }).vm.$emit("place", { kind: "sound", id: "s-new" });
    expect(createPad.mock.calls[0]?.[0]).toEqual({ pad: { page_id: "pg-a", lane: 3, grid_row: 1 }, soundIds: ["s-new"] });
  });

  it("does not open the library for a pad tapped", async () => {
    screen.wide = false;
    const w = mountView({ MobileSheet });
    grid(w).vm.$emit("select", { lane: 0, row: 0, padId: "sound-pad" });
    await w.vm.$nextTick();
    expect(librarySheet(w)?.props("open")).toBe(false);
  });
});

describe("?pad= and the Edit tool", () => {
  // A grid that draws each pad's cell, so the editor has the pad's element to sit beside.
  const DeckGrid = {
    name: "DeckGrid",
    template: '<div><div v-for="p in pads" :key="p.id" :data-cell="`${p.lane}:${p.grid_row}`" /></div>',
    setup: () => ({ pads: padRows }),
  };

  it("unlocks a locked deck, switches to the pad's page and opens its quick editor", async () => {
    deckLocked.value = true;
    route.query = { pad: "b-pad" };
    const w = mountView({ DeckGrid }, true);
    await flushPromises();
    expect(dispatch).toHaveBeenCalledWith({ type: "lock", locked: false });
    expect(useSoundboardUiStore().soundboardActivePage).toBe("pg-b");
    expect(w.findComponent({ name: "PadQuickPopover" }).props("padId")).toBe("b-pad");
  });

  it("opens the hold sheet instead on a phone", async () => {
    screen.wide = false;
    route.query = { pad: "sound-pad" };
    const w = mountView();
    await flushPromises();
    expect(w.findComponent({ name: "PadHoldSheet" }).props("padId")).toBe("sound-pad");
    expect(w.findComponent({ name: "PadQuickPopover" }).exists()).toBe(false);
  });

  it("answers the Edit tool's request and spends it", async () => {
    const w = mountView({ DeckGrid }, true);
    editRequest.value = { padId: "scene-pad" };
    await flushPromises();
    expect(w.findComponent({ name: "PadQuickPopover" }).props("padId")).toBe("scene-pad");
  });

  it("keeps the URL in sync with a pad picked on the grid, without pushing history", async () => {
    const w = mountView();
    grid(w).vm.$emit("select", { lane: 0, row: 0, padId: "sound-pad" });
    await w.vm.$nextTick();
    expect(replace).toHaveBeenCalledWith({ query: { pad: "sound-pad" } });
  });
});

describe("a campaign with no pages", () => {
  it("gets exactly one Main page, however often the list re-reads", async () => {
    pages.value = [];
    const w = mountView();
    pages.value = [];
    await w.vm.$nextTick();
    pagesReady.value = false;
    pagesReady.value = true;
    await w.vm.$nextTick();
    expect(createPage).toHaveBeenCalledOnce();
    expect(createPage.mock.calls[0]?.[0]).toEqual({ name: "Main", sort_order: 0 });
  });

  it("creates nothing when pages exist", () => {
    mountView();
    expect(createPage).not.toHaveBeenCalled();
  });
});

describe("?sound=", () => {
  const MobileSheet = { name: "MobileSheet", props: ["open", "title", "showUntil"], template: "<div><slot /></div>" };
  const librarySheet = (w: VueWrapper) =>
    w.findAllComponents({ name: "MobileSheet" }).find((sheet) => sheet.props("title") === "Library");

  // Bug caught: "Open track" after the Familiar made a track went to the bare board, the page the DM was already on,
  // so on a phone the button did nothing at all.
  it("opens the library sheet on a phone on that sound, and spends the param", async () => {
    screen.wide = false;
    route.query = { sound: "s-new" };
    const w = mountView({ MobileSheet });
    await w.vm.$nextTick();
    expect(librarySheet(w)?.props("open")).toBe(true);
    expect(librarySheet(w)?.findComponent({ name: "DeckLibraryPanel" }).props("focusSoundId")).toBe("s-new");
    expect(replace).toHaveBeenCalledWith({ query: { sound: undefined } });
  });

  it("hands a wide screen's library the sound, and clears it once focused", async () => {
    route.query = { sound: "s-new" };
    const w = mountView();
    await w.vm.$nextTick();
    const panel = w.findComponent({ name: "DeckLibraryPanel" });
    expect(panel.props("focusSoundId")).toBe("s-new");
    panel.vm.$emit("focused");
    await w.vm.$nextTick();
    expect(w.findComponent({ name: "DeckLibraryPanel" }).props("focusSoundId")).toBeNull();
  });
});
