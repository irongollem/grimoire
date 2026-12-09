// MapWorkbench (epic #884 S6) — the extracted Cartographer editing surface.
// A focused smoke test: it must mount cleanly both with and without the
// `site` prop; with no `site`, the workbench must look and behave exactly like
// the pre-extraction standalone editor.
//
// Every data-fetching composable MapWorkbench itself touches (notes/
// encounters/traps/features/published-sites/tile-packs/campaign store) is
// mocked out — this test is about the prop surface, not about exercising
// Supabase.
import { mount, flushPromises, enableAutoUnmount } from "@vue/test-utils";
import { computed, h, ref, shallowRef } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MapWorkbench from "./MapWorkbench.vue";
import CartographerToolRail from "../../components/CartographerToolRail.vue";
import { emptyLayers, type DungeonMap } from "@/types/dungeonMap.types";
import type { MapStackSource } from "@/lib/locations/mapStack";
import type { LibraryTilePack } from "@/cartographer/public/lib/userPack.types";
import type { TilePackManifest } from "@/cartographer/public/lib/packSchema";
import { useToast } from "@/composables/useToast";

vi.mock("@/stores/campaign", () => ({
  useCampaignStore: () => ({ activeCampaignId: null }),
}));
vi.mock("@/composables/notes/useNotes", () => ({ useNotes: () => ({ data: ref([]) }) }));
vi.mock("@/composables/encounters/useEncounters", () => ({ useEncounters: () => ({ data: ref([]) }) }));
vi.mock("@/composables/dungeon-features/useTraps", () => ({
  useTraps: () => ({ data: ref([]) }),
  useTrapIndex: () => ({ data: ref([]) }),
  useTrapResolver: () => ({ byId: ref(new Map()) }),
}));
vi.mock("@/composables/dungeon-features/useDungeonFeatures", () => ({
  useDungeonFeatures: () => ({ data: ref([]) }),
  useDungeonFeatureIndex: () => ({ data: ref([]) }),
  useDungeonFeatureResolver: () => ({ byId: ref(new Map()) }),
}));
vi.mock("@/cartographer/composables/useLibraryDressing", () => ({
  useDressingCatalog: () => ({ catalog: shallowRef(new Map()) }),
  useAllLibraryDressing: () => ({ data: ref([]) }),
}));
vi.mock("@/cartographer/composables/usePublishedSites", () => ({ usePublishedSites: () => ({ data: ref([]) }) }));
vi.mock("@/cartographer/public/composables/useTilePacks", () => ({
  useTilePacks: () => ({ campaignPacks: ref([]) }),
  loadUserPack: vi.fn(),
}));

// Shared tile packs (#889 S6) — MapWorkbench now reads the library table via
// this composable instead of a hardcoded BUNDLED_PACKS array. `mockLibraryRows`
// is a real ref (mutable by a test even after mount, to simulate a query
// refetch) that every call to the mocked `useLibraryTilePacks()` derives its
// `publishedPacks` from, so a test can arrange the table's contents before
// mounting and/or mutate it mid-test. `vi.mock` factories are hoisted above
// every other module-level statement, so the shared state they close over
// must itself be built inside `vi.hoisted` — a bare top-level `const` here
// would still be in the temporal dead zone when the factory below runs.
const { mockLibraryRows, mockLibraryLoading, mockLoadLibraryPack } = vi.hoisted(() => {
  // eslint-disable-next-line no-restricted-imports -- see note below
  const { ref } = require("vue") as typeof import("vue");
  type LibraryTilePackLike = { pack_id: string; status: string; manifest: { name: string } };
  return {
    mockLibraryRows: ref<LibraryTilePackLike[]>([]),
    mockLibraryLoading: ref(false),
    mockLoadLibraryPack: vi.fn((pack: LibraryTilePackLike) =>
      pack.pack_id === "no-assets"
        ? Promise.reject(new Error("no CDN objects for this pack in tests"))
        : Promise.resolve({
            manifest: pack.manifest,
            validation: { valid: true, missing: [], extras: [], warnings: [] },
            getTile: () => ({ source: new Image(), isPlaceholder: true }),
            variantCount: () => 1,
          }),
    ),
  };
});
vi.mock("@/cartographer/public/composables/useLibraryTilePacks", () => ({
  useLibraryTilePacks: () => ({
    packs: { isLoading: mockLibraryLoading },
    publishedPacks: computed(() => mockLibraryRows.value.filter((p) => p.status === "published")),
  }),
  loadLibraryPack: mockLoadLibraryPack,
}));

// "Find walls in the picture" (#1197): the finder's own behaviour is covered in usePictureWallFinder.test.ts. Here it is a
// stand-in whose state the test sets, so what is under test is what the workbench does with it: which slip shows, what
// the entry buttons ask for, and where the DM lands after Keep.
const { fakeFinder } = vi.hoisted(() => {
  // eslint-disable-next-line no-restricted-imports -- see note above
  const { ref, reactive, computed } = require("vue") as typeof import("vue");
  const proposals = ref<{ ring: [number, number][]; kept: boolean }[]>([]);
  return {
    fakeFinder: {
      active: ref(false), busy: ref(false), settling: ref(false), proposals,
      options: reactive({ tolerance: 0.2, inset: 0.15, snapToGrid: true }),
      keptCount: computed(() => proposals.value.filter((p) => p.kept).length),
      find: vi.fn(), toggle: vi.fn(), keepAll: vi.fn(), dropAll: vi.fn(), cancel: vi.fn(), apply: vi.fn(() => 0), ringAt: vi.fn(() => null),
    },
  };
});
vi.mock("@/cartographer/composables/usePictureWallFinder", () => ({ usePictureWallFinder: () => fakeFinder }));

function libraryPack(overrides: Partial<LibraryTilePack> & { pack_id: string; name: string }): LibraryTilePack {
  const manifest: TilePackManifest = {
    pack_id: overrides.pack_id,
    name: overrides.name,
    description: "",
    pack_version: 1,
    schema_version: 1,
    base_tile_size: 128,
    assets: {},
  };
  return {
    id: `row-${overrides.pack_id}`,
    pack_version: 1,
    description: "",
    schema_version: 1,
    manifest,
    status: "published",
    content_source_key: "grimoire-art",
    license_keys: ["cc0"],
    ai_provenance: null,
    sort_order: 0,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

beforeEach(() => {
  setActivePinia(createPinia());
  mockLibraryRows.value = [];
  mockLibraryLoading.value = false;
  mockLoadLibraryPack.mockClear();
});

// Several tests below mount MapWorkbench against a shared, mutable
// `mockLibraryRows` (needed so the "refetch" test can react to a post-mount
// mutation) — every other component ever mounted in this file subscribes to
// that same ref via the mocked `useLibraryTilePacks`, so a wrapper left
// mounted past its own test would still react to a later test's mutation
// and patch against a torn-down tree. Auto-unmounting after every test (not
// just the new ones) is the fix, not a per-test workaround.
enableAutoUnmount(afterEach);

// The Plan layer (#884 S7b) — `usePlanPalette` calls these for real
// (TanStack Query/mutation composables), which need a QueryClient this
// prop-surface smoke test never installs. Stubbed the same way every other
// data-fetching composable above already is: this file is about the prop
// surface, not about exercising Supabase.
const { mutationStub } = vi.hoisted(() => ({
  mutationStub: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(async () => ({ id: "stub-id" })), isPending: { value: false } }),
}));
vi.mock("@/composables/locations/useLocationMapRegions", () => ({
  useLocationMapRegions: () => ({ data: ref([]) }),
  useCreateLocationMapRegion: mutationStub,
  useUpdateLocationMapRegion: mutationStub,
  useDeleteLocationMapRegion: mutationStub,
  dmEdit: (update: unknown) => ({ ...(update as object), derived_from: "dm" }),
}));
vi.mock("@/composables/locations/useLocationDoors", () => ({
  useCreateLocationDoor: mutationStub,
  useUpdateLocationDoor: mutationStub,
  useDeleteLocationDoor: mutationStub,
}));
vi.mock("@/composables/locations/useSiteDoors", () => ({ useSiteDoors: () => ({ data: ref([]) }) }));
vi.mock("@/composables/locations/useLocations", () => ({ useLocations: () => ({ data: ref([]) }) }));

/** Whether the rail offers a tool by this name (its buttons carry it as the accessible name). */
/** A layer tab by its name; the key beside the word is part of the button's text. */
function layerTab(wrapper: ReturnType<typeof mount>, name: string) {
  return wrapper.findAll('[aria-label="Map layer"] button').find((b) => b.find("span").text() === name);
}

function tool(wrapper: ReturnType<typeof mount>, label: string): boolean {
  return wrapper.find(`nav[aria-label="Map tools"] [aria-label="${label}"]`).exists();
}

const baseMap: DungeonMap = {
  id: "map-1",
  user_id: "user-1",
  campaign_id: null,
  name: "Test Dungeon",
  description: null,
  layers: emptyLayers(),
  metadata: {},
  default_pack_id: null,
  darkness: "daylight",
  tags: [],
  notes: null,
  rev: 1,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const siteWithPicture: MapStackSource & { id: string } = {
  id: "site-1",
  map_url: "https://example.test/picture.webp",
  grid_calibration: { cells_per_image_width: 10, origin_x_pct: 0, origin_y_pct: 0 },
  map_layer_url: null,
  map_layer_stand_url: null,
  map_layer_calibration: null,
  plan_size: null,
};

// #878 S2 — a site with nothing drawn yet: `hasAnyMapLayer` is false, so
// Build should still open on the Drawing (there is no image to trace over).
const siteWithNoImagery: MapStackSource & { id: string } = {
  id: "site-2",
  map_url: null,
  grid_calibration: null,
  map_layer_url: null,
  map_layer_stand_url: null,
  map_layer_calibration: null,
  plan_size: null,
};

// A Drawing-only site (no Picture) — `hasAnyMapLayer` must read Drawing too,
// not just Picture, so this is the second half of "any map imagery".
const siteWithDrawing: MapStackSource & { id: string } = {
  id: "site-3",
  map_url: null,
  grid_calibration: null,
  map_layer_url: "https://example.test/drawing.webp",
  map_layer_stand_url: null,
  map_layer_calibration: { cells_per_image_width: 10, origin_x_pct: 0, origin_y_pct: 0 },
  plan_size: null,
};

describe("MapWorkbench", () => {
  it("keeps the browser's middle-press autoscroll off the canvas, and only for the middle button", () => {
    const wrapper = mount(MapWorkbench, { props: { map: baseMap }, ...editModeStubs });
    const canvas = wrapper.find("canvas.touch-none").element;
    const middle = new MouseEvent("mousedown", { button: 1, bubbles: true, cancelable: true });
    canvas.dispatchEvent(middle);
    expect(middle.defaultPrevented).toBe(true);
    const left = new MouseEvent("mousedown", { button: 0, bubbles: true, cancelable: true });
    canvas.dispatchEvent(left);
    expect(left.defaultPrevented).toBe(false);
  });

  it("takes Space only while the pointer is over the map", () => {
    const wrapper = mount(MapWorkbench, { props: { map: baseMap }, ...editModeStubs });
    const area = wrapper.find("canvas.touch-none").element.closest(".relative") as HTMLElement;
    const space = (): KeyboardEvent => new KeyboardEvent("keydown", { key: " ", code: "Space", cancelable: true });

    const away = space();
    window.dispatchEvent(away);
    expect(away.defaultPrevented).toBe(false);

    area.dispatchEvent(new Event("pointerenter"));
    const over = space();
    window.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(true);

    area.dispatchEvent(new Event("pointerleave"));
    window.dispatchEvent(new KeyboardEvent("keyup", { key: " ", code: "Space" }));
    const left = space();
    window.dispatchEvent(left);
    expect(left.defaultPrevented).toBe(false);
  });

  // The editor mounts the drawer's panels (real Pinia/TanStack deps), stubbed
  // out here since these tests are only about the rail and the bar.
  // ZoningList (the one list of Zoning) is stubbed for the same reason: it reaches for
  // `useQuests`/`useQuestBeat`/`useQuestBeats` (TanStack Query) and the quest rules query,
  // neither of which this prop-surface smoke test installs.
  const editModeStubs = {
    global: {
      stubs: {
        ZoningList: true,
        SiteWaysOutPanel: true,
      },
    },
  };

  it("shows no layer selector or Plan palette without a site, even in edit mode", () => {
    const wrapper = mount(MapWorkbench, { props: { map: baseMap }, ...editModeStubs });
    expect(wrapper.text()).not.toContain("Drawing");
    expect(tool(wrapper, "Zone")).toBe(false);
  });

  it("offers the Water terrain tool in the Drawing palette, in the Terrain family's slip", async () => {
    const wrapper = mount(MapWorkbench, { props: { map: baseMap }, ...editModeStubs });
    expect(tool(wrapper, "Terrain")).toBe(true);
    await wrapper.find('nav[aria-label="Map tools"] [aria-label="Terrain"]').trigger("click");
    expect(wrapper.find("[data-slip]").text()).toContain("Water");
  });

  it("shows the layer selector with a site, in edit mode, and can switch layers by hand", async () => {
    const wrapper = mount(MapWorkbench, { props: { map: baseMap, site: siteWithNoImagery }, ...editModeStubs });
    expect(wrapper.text()).toContain("Drawing");
    expect(wrapper.text()).toContain("Zoning");
    // A site with nothing drawn yet opens on the Drawing's own tool palette…
    expect(tool(wrapper, "Draw")).toBe(true);

    const planButton = layerTab(wrapper, "Zoning");
    await planButton?.trigger("click");
    // …and switches to the Plan's four tools once selected by hand.
    expect(tool(wrapper, "Zone")).toBe(true);
  });

  it("shows Zoning's one list and the Ways out, both editable (#1125 frame 19)", () => {
    const wrapper = mount(MapWorkbench, {
      props: { map: baseMap, site: siteWithPicture },
      ...editModeStubs,
    });
    expect(wrapper.findComponent({ name: "ZoningList" }).exists()).toBe(true);
    const ways = wrapper.findComponent({ name: "SiteWaysOutPanel" });
    expect(ways.props("editable")).toBe(true);
    expect(ways.props("siteId")).toBe(siteWithPicture.id);
  });

  // #878 S2 — the DM who traced rooms could never find Pen/Shape because
  // Build always opened on the Drawing, even for a site that already had
  // imagery to trace over. These four cover the new initial-default rule.
  describe("initial layer default (#878 S2)", () => {
    it("opens on Drawing without a site at all (the standalone /cartographer route)", () => {
      const wrapper = mount(MapWorkbench, { props: { map: baseMap }, ...editModeStubs });
      expect(tool(wrapper, "Draw")).toBe(true);
      expect(tool(wrapper, "Zone")).toBe(false);
    });

    it("opens on Drawing for a site with no map imagery yet", () => {
      const wrapper = mount(MapWorkbench, {
        props: { map: baseMap, site: siteWithNoImagery },
        ...editModeStubs,
      });
      expect(tool(wrapper, "Draw")).toBe(true);
      expect(tool(wrapper, "Zone")).toBe(false);
    });

    it("opens on Plan for a site whose imagery is a Picture", () => {
      const wrapper = mount(MapWorkbench, {
        props: { map: baseMap, site: siteWithPicture },
        ...editModeStubs,
      });
      expect(tool(wrapper, "Zone")).toBe(true);
      // "Draw" only ever appears on the Drawing's own rail.
      expect(tool(wrapper, "Draw")).toBe(false);
    });

    it("opens on Plan for a site whose imagery is a Drawing (no Picture)", () => {
      const wrapper = mount(MapWorkbench, {
        props: { map: baseMap, site: siteWithDrawing },
        ...editModeStubs,
      });
      expect(tool(wrapper, "Zone")).toBe(true);
      expect(tool(wrapper, "Draw")).toBe(false);
    });

    it("opens on the layer the host was sent for, over the default (a \"Place it\" link asks for the Plan)", () => {
      const plan = mount(MapWorkbench, {
        props: { map: baseMap, site: siteWithNoImagery, startLayer: "plan" },
        ...editModeStubs,
      });
      expect(tool(plan, "Zone")).toBe(true);
      const drawing = mount(MapWorkbench, {
        props: { map: baseMap, site: siteWithPicture, startLayer: "drawing" },
        ...editModeStubs,
      });
      expect(tool(drawing, "Draw")).toBe(true);
    });

    it("keeps the DM's own layer choice — a later prop update does not force it back", async () => {
      const wrapper = mount(MapWorkbench, {
        props: { map: baseMap, site: siteWithPicture },
        ...editModeStubs,
      });
      // Starts on Plan (site has a Picture)…
      expect(tool(wrapper, "Zone")).toBe(true);

      const drawingButton = layerTab(wrapper, "Drawing");
      await drawingButton?.trigger("click");
      expect(tool(wrapper, "Draw")).toBe(true);

      // …a prop change that would re-run any watcher must not force Plan
      // back — the default is read once at setup, never re-applied.
      await wrapper.setProps({ map: { ...baseMap, name: "Renamed" } });
      expect(tool(wrapper, "Draw")).toBe(true);
      expect(tool(wrapper, "Zone")).toBe(false);
    });
  });

  // #889 S6 — the picker used to be a hardcoded BUNDLED_PACKS array; it now
  // reads the `library_tile_packs` table via `useLibraryTilePacks`.
  // #1125 canvas frame 07: the Picture is a layer of its own, and an uncalibrated one is fitted, not black.
  describe("the Picture layer (#1125)", () => {
    const uncalibrated: MapStackSource & { id: string; is_battle_map: boolean } = {
      ...siteWithPicture,
      id: "karkholok",
      grid_calibration: null,
      is_battle_map: false,
    };

    /** An image that decodes at once to a 3000 x 2000 picture, which jsdom never does. */
    class DecodedImage {
      naturalWidth = 3000;
      naturalHeight = 2000;
      onload: (() => void) | null = null;
      set src(_value: string) { queueMicrotask(() => this.onload?.()); }
    }
    beforeEach(() => { vi.stubGlobal("Image", DecodedImage); });
    afterEach(() => { vi.unstubAllGlobals(); });

    const mountPicture = async (site: MapStackSource & { id: string; is_battle_map?: boolean }, extra: object = {}) => {
      const wrapper = mount(MapWorkbench, { props: { map: baseMap, site, ...extra }, ...editModeStubs });
      await flushPromises();
      return wrapper;
    };
    const press = (wrapper: ReturnType<typeof mount>, label: string) =>
      wrapper.findAll("button").find((b) => b.text() === label)!.trigger("click");

    it("offers Base image, Drawing and Zoning, in that order", async () => {
      const wrapper = await mountPicture(uncalibrated);
      const labels = wrapper.findAll('[aria-label="Map layer"] button').map((b) => b.find("span").text());
      expect(labels).toEqual(["Base image", "Drawing", "Zoning"]);
    });

    it("opens a site whose only map is a picture with no grid on the Picture, not on a black canvas", async () => {
      const wrapper = await mountPicture(uncalibrated);
      expect(wrapper.find("[data-slip]").text()).toContain("Line up the grid to trace and draw over it.");
      expect(wrapper.find('img[alt="The picture under this map"]').exists()).toBe(true);
    });

    it("still opens on the Plan for a picture that has its grid (nothing to line up)", async () => {
      const wrapper = await mountPicture({ ...siteWithPicture, is_battle_map: false });
      expect(tool(wrapper, "Zone")).toBe(true);
    });

    it("lines the grid up on the picture and hands the host the result only when Done is pressed", async () => {
      const wrapper = await mountPicture(uncalibrated);
      await press(wrapper, "Line up the grid");
      expect(wrapper.findComponent({ name: "MapGridLineUp" }).exists()).toBe(true);
      expect(wrapper.emitted("update:pictureCalibration")).toBeUndefined();

      await press(wrapper, "Done");
      const [written] = wrapper.emitted("update:pictureCalibration")![0] as [{ cells_per_image_width: number }];
      expect(written.cells_per_image_width).toBe(30);
      expect(wrapper.findComponent({ name: "MapGridLineUp" }).exists()).toBe(false);
    });

    it("throws the grid away on Cancel", async () => {
      const wrapper = await mountPicture(uncalibrated);
      await press(wrapper, "Line up the grid");
      await press(wrapper, "Cancel");
      expect(wrapper.emitted("update:pictureCalibration")).toBeUndefined();
    });

    it("keeps the origin cell a publish wrote when the grid is lined up again", async () => {
      const styled = { ...siteWithPicture, is_battle_map: false, grid_calibration: { cells_per_image_width: 10, origin_x_pct: 0, origin_y_pct: 0, origin_cell_x: 4, origin_cell_y: 7 } };
      const wrapper = await mountPicture(styled, { startLayer: "picture" });
      await press(wrapper, "Line up the grid");
      // Changing the count rebuilds the grid; the origin cell is not part of what the DM is lining up.
      const across = wrapper.find('input[aria-label="Squares across"]');
      await across.setValue("20");
      await across.trigger("change");
      await press(wrapper, "Done");
      expect(wrapper.emitted("update:pictureCalibration")![0][0]).toMatchObject({ cells_per_image_width: 20, origin_cell_x: 4, origin_cell_y: 7 });
    });

    it("hands the host the upload, the removal and the battle-map flag; it writes none of them itself", async () => {
      const wrapper = await mountPicture({ ...uncalibrated, is_battle_map: true });
      await press(wrapper, "Remove");
      expect(wrapper.emitted("picture-remove")).toHaveLength(1);
      const file = new File(["x"], "m.png", { type: "image/png" });
      const input = wrapper.find('input[type="file"]');
      Object.defineProperty(input.element, "files", { value: [file] });
      await input.trigger("change");
      expect(wrapper.emitted("picture-upload")![0]).toEqual([file]);
      await wrapper.find('input[type="checkbox"]').setValue(false);
      expect(wrapper.emitted("update:isBattleMap")![0]).toEqual([false]);
    });

    it("shows the base image under Drawing with a 'Grid not lined up' chip, and the chip goes to the line-up", async () => {
      const wrapper = await mountPicture(uncalibrated, { startLayer: "drawing" });
      expect(tool(wrapper, "Draw")).toBe(true);
      const chip = wrapper.findAll("button").find((b) => b.text() === "Grid not lined up");
      expect(chip).toBeDefined();
      await chip!.trigger("click");
      expect(wrapper.findComponent({ name: "MapGridLineUp" }).exists()).toBe(true);
    });

    it("shows no chip once the picture has a grid of its own", async () => {
      const wrapper = await mountPicture({ ...siteWithPicture, is_battle_map: false }, { startLayer: "drawing" });
      expect(wrapper.findAll("button").some((b) => b.text() === "Grid not lined up")).toBe(false);
    });

    describe("Trace the walls (frame 02)", () => {
      const calibrated = { ...siteWithPicture, is_battle_map: false };
      const armAngledWall = async (wrapper: ReturnType<typeof mount>) => {
        await wrapper.find('nav[aria-label="Map tools"] [aria-label="Walls"]').trigger("click");
        await wrapper.findAll('[data-slip] [aria-label="Walls tools"] button').find((b) => b.text().startsWith("Angled wall"))!.trigger("click");
      };
      /** The pressed side of the "New wall visibility" control. */
      const newWallVisibility = (wrapper: ReturnType<typeof mount>): string => {
        const group = wrapper.find('[aria-label="New wall visibility"]');
        const on = group.findAll("button").find((b) => b.attributes("aria-pressed") === "true" || b.attributes("aria-checked") === "true");
        return on!.text();
      };
      const tiledMap: DungeonMap = { ...baseMap, layers: { ...emptyLayers(), solidBlock: { "1,1": { pack_id: "p", pack_version: 1, variant: 0 } } } };

      it("starts new walls Hidden on a picture map with nothing painted", async () => {
        const wrapper = await mountPicture(calibrated, { startLayer: "drawing" });
        await armAngledWall(wrapper);
        expect(newWallVisibility(wrapper)).toBe("Hidden");
      });

      it("keeps new walls Visible on a tiled map, even with a picture", async () => {
        const wrapper = await mountPicture(calibrated, { startLayer: "drawing", map: tiledMap });
        await armAngledWall(wrapper);
        expect(newWallVisibility(wrapper)).toBe("Visible");
      });

      it("keeps new walls Visible on a map with no picture", async () => {
        const wrapper = await mountPicture(siteWithNoImagery, { startLayer: "drawing" });
        await armAngledWall(wrapper);
        expect(newWallVisibility(wrapper)).toBe("Visible");
      });

      it("switches new walls to Hidden when the picture arrives after the map opened", async () => {
        const wrapper = await mountPicture(siteWithNoImagery, { startLayer: "drawing" });
        await wrapper.setProps({ site: calibrated });
        await flushPromises();
        await armAngledWall(wrapper);
        expect(newWallVisibility(wrapper)).toBe("Hidden");
      });

      it("leaves the DM's own choice alone when another map arrives", async () => {
        const wrapper = await mountPicture(calibrated, { startLayer: "drawing" });
        await armAngledWall(wrapper);
        await wrapper.find('[aria-label="New wall visibility"]').findAll("button").find((b) => b.text() === "Visible")!.trigger("click");
        await wrapper.setProps({ map: { ...baseMap, id: "another-level" } });
        expect(newWallVisibility(wrapper)).toBe("Visible");
      });

      it("gives up a wall finding when another map arrives, and not when the same map is saved again", async () => {
        const wrapper = await mountPicture(calibrated, { startLayer: "drawing" });
        fakeFinder.cancel.mockClear();
        await wrapper.setProps({ map: { ...baseMap, name: "Renamed" } });
        expect(fakeFinder.cancel).not.toHaveBeenCalled();
        await wrapper.setProps({ map: { ...baseMap, id: "another-level" } });
        expect(fakeFinder.cancel).toHaveBeenCalledTimes(1);
      });

      it("drops a door that is waiting for its rooms when the DM leaves Zoning, since its wall can move on the Drawing", async () => {
        const wrapper = await mountPicture(calibrated, { startLayer: "plan" });
        const { plan } = wrapper.vm as unknown as {
          plan: { askDoorEnds(site: { kind: "wall"; wallId: string; from: [number, number]; to: [number, number] }): void; pendingDoor: { value: unknown } };
        };
        plan.askDoorEnds({ kind: "wall", wallId: "w", from: [4, 0], to: [5, 0] });
        expect(plan.pendingDoor.value).not.toBeNull();
        await layerTab(wrapper, "Drawing")!.trigger("click");
        expect(plan.pendingDoor.value).toBeNull();
      });

      it("offers the action on a lined-up grid, and it goes to Drawing with the Angled wall tool", async () => {
        const wrapper = await mountPicture(calibrated, { startLayer: "picture" });
        await press(wrapper, "Trace the walls");
        expect(tool(wrapper, "Draw")).toBe(true);
        expect(wrapper.find("[data-slip]").text()).toContain("Click the first point to close the ring");
      });

      it("does not offer it before the grid is lined up, nor while lining it up", async () => {
        const wrapper = await mountPicture(uncalibrated, { startLayer: "picture" });
        expect(wrapper.findAll("button").some((b) => b.text() === "Trace the walls")).toBe(false);
        const lined = await mountPicture(calibrated, { startLayer: "picture" });
        await press(lined, "Line up the grid");
        expect(lined.findAll("button").some((b) => b.text() === "Trace the walls")).toBe(false);
      });
    });

    describe("Find walls in the picture (#1197)", () => {
      const calibrated = { ...siteWithPicture, is_battle_map: false };
      const square: [number, number][] = [[0, 0], [4, 0], [4, 4], [0, 4]];
      beforeEach(() => {
        fakeFinder.active.value = false;
        fakeFinder.proposals.value = [{ ring: square, kept: true }, { ring: square, kept: true }];
        for (const f of [fakeFinder.find, fakeFinder.cancel, fakeFinder.apply]) f.mockClear();
      });
      // The stand-in is shared by the whole file: a test that opened it must not leave it open for the next.
      afterEach(() => { fakeFinder.active.value = false; });

      it("is asked for from the Base image slip and from the Angled wall slip", async () => {
        const onPicture = await mountPicture(calibrated, { startLayer: "picture" });
        await press(onPicture, "Find walls in the picture");
        expect(fakeFinder.find).toHaveBeenCalledTimes(1);
        const onDrawing = await mountPicture(calibrated, { startLayer: "drawing" });
        await onDrawing.find('nav[aria-label="Map tools"] [aria-label="Walls"]').trigger("click");
        await onDrawing.findAll('[data-slip] [aria-label="Walls tools"] button').find((b) => b.text().startsWith("Angled wall"))!.trigger("click");
        await press(onDrawing, "Find walls in the picture");
        expect(fakeFinder.find).toHaveBeenCalledTimes(2);
      });

      it("lays the proposals over the Drawing when asked from the Base image tab, which has no grid to draw rings on", async () => {
        const wrapper = await mountPicture(calibrated, { startLayer: "picture" });
        await press(wrapper, "Find walls in the picture");
        expect(layerTab(wrapper, "Drawing")!.attributes("aria-pressed")).toBe("true");
      });

      it("is not offered under the Angled wall tool for a picture whose grid is not lined up", async () => {
        const wrapper = await mountPicture(uncalibrated, { startLayer: "drawing" });
        await wrapper.find('nav[aria-label="Map tools"] [aria-label="Walls"]').trigger("click");
        await wrapper.findAll('[data-slip] [aria-label="Walls tools"] button').find((b) => b.text().startsWith("Angled wall"))!.trigger("click");
        expect(wrapper.findAll("button").some((b) => b.text() === "Find walls in the picture")).toBe(false);
      });

      it.each(["picture", "drawing", "plan"] as const)("replaces the %s tab's slip while it is open", async (layer) => {
        fakeFinder.active.value = true;
        const wrapper = await mountPicture(calibrated, { startLayer: layer });
        const slips = wrapper.findAll("[data-slip]").filter((n) => n.text().includes("Walls found in the picture"));
        expect(slips).toHaveLength(1);
        expect(slips[0].text()).toContain("2 rings proposed.");
        // The tab's own slip is gone: Trace the walls belongs to the Base image slip.
        expect(wrapper.findAll("button").some((b) => b.text() === "Trace the walls")).toBe(false);
      });

      it("Keep takes the DM to the Drawing with Select in hand, and says what was added", async () => {
        // From the Base image tab, with the Wall tool the last one used on the Drawing (Select is the default, so it
        // would pass for nothing).
        const wrapper = await mountPicture(calibrated, { startLayer: "drawing" });
        await wrapper.find('nav[aria-label="Map tools"] [aria-label="Walls"]').trigger("click");
        await layerTab(wrapper, "Base image")!.trigger("click");
        fakeFinder.active.value = true;
        fakeFinder.apply.mockReturnValueOnce(2);
        await flushPromises();
        await press(wrapper, "Keep all 2");
        expect(fakeFinder.apply).toHaveBeenCalledTimes(1);
        const select = wrapper.find('nav[aria-label="Map tools"] [aria-label="Select"]');
        expect(select.exists()).toBe(true); // the Drawing's rail, not the Base image's
        expect(select.attributes("aria-pressed")).toBe("true");
        expect(useToast().toasts.value.map((t) => [t.type, t.message])).toContainEqual(["success", "2 rings of hidden wall added. Adjust them with Select."]);
      });

      it("Keep with nothing written moves nobody and says nothing", async () => {
        fakeFinder.active.value = true;
        const wrapper = await mountPicture(calibrated, { startLayer: "picture" });
        const before = useToast().toasts.value.length;
        expect(wrapper.find('nav[aria-label="Map tools"]').exists()).toBe(false); // on the Base image tab
        await press(wrapper, "Keep all 2");
        expect(wrapper.find('nav[aria-label="Map tools"]').exists()).toBe(false);
        expect(useToast().toasts.value).toHaveLength(before);
      });
    });

    it("names an unnamed drawing after the site, not 'Untitled Map'", async () => {
      const wrapper = await mountPicture(siteWithNoImagery, { map: null, defaultName: "Karkholok" });
      expect((wrapper.vm as unknown as { getName(): string }).getName()).toBe("Karkholok");
    });
  });

  describe("tile-pack picker reads the library table (#889 S6)", () => {
    it("offers published library packs instead of a hardcoded list, and excludes drafts", async () => {
      mockLibraryRows.value = [
        libraryPack({ pack_id: "sunny-meadow", name: "Sunny Meadow", sort_order: 0 }),
        libraryPack({ pack_id: "unpublished-pack", name: "Draft Pack", status: "draft", sort_order: 1 }),
      ];
      const wrapper = mount(MapWorkbench, { props: { map: baseMap }, ...editModeStubs });
      await flushPromises();

      const bundledPacks = wrapper.findComponent(CartographerToolRail).props("tileSet")?.packs;
      expect(bundledPacks?.map((p) => p.pack_id)).toEqual(["sunny-meadow"]);
    });

    it("shows a real empty state when nothing is published, never a fallback constant", async () => {
      mockLibraryRows.value = [];
      const wrapper = mount(MapWorkbench, { props: { map: baseMap }, ...editModeStubs });
      await flushPromises();

      expect(wrapper.text()).toContain("No tile packs are published yet");
      const vm = wrapper.vm as unknown as { getCurrentPackId: () => string };
      expect(vm.getCurrentPackId()).toBe("");
    });

    it("defaults to the first published pack the query returns", async () => {
      mockLibraryRows.value = [
        libraryPack({ pack_id: "aaa-first", name: "Aaa First", sort_order: 0 }),
        libraryPack({ pack_id: "zzz-last", name: "Zzz Last", sort_order: 1 }),
      ];
      const wrapper = mount(MapWorkbench, { props: { map: baseMap }, ...editModeStubs });
      await flushPromises();

      const vm = wrapper.vm as unknown as { getCurrentPackId: () => string };
      expect(vm.getCurrentPackId()).toBe("aaa-first");
    });

    it("keeps a pack with no loadable assets in the picker (procedural-fallback guarantee)", async () => {
      mockLibraryRows.value = [
        libraryPack({ pack_id: "stone-dungeon", name: "Stone Dungeon", sort_order: 0 }),
        libraryPack({ pack_id: "no-assets", name: "No Assets Yet", sort_order: 1 }),
      ];
      const wrapper = mount(MapWorkbench, { props: { map: baseMap }, ...editModeStubs });
      await flushPromises();

      // Still listed even though its own runtime load rejects below — the
      // picker's contents come from the table, never from load success.
      const bundledPacks = wrapper.findComponent(CartographerToolRail).props("tileSet")?.packs;
      expect(bundledPacks?.map((p) => p.pack_id)).toEqual(["stone-dungeon", "no-assets"]);

      const vm = wrapper.vm as unknown as { getRuntimes: () => Map<string, unknown> };
      expect(vm.getRuntimes().has("stone-dungeon")).toBe(true);
      // The one pack whose load rejected never got a runtime entry — but
      // that per-pack failure didn't take the rest of the component down.
      expect(vm.getRuntimes().has("no-assets")).toBe(false);
      expect(wrapper.exists()).toBe(true);
    });

    it("keeps a DM's own pack choice when the library query refetches", async () => {
      mockLibraryRows.value = [
        libraryPack({ pack_id: "stone-dungeon", name: "Stone Dungeon", sort_order: 0 }),
        libraryPack({ pack_id: "icy-cave", name: "Icy Cave", sort_order: 1 }),
      ];
      const wrapper = mount(MapWorkbench, { props: { map: baseMap }, ...editModeStubs });
      await flushPromises();
      const vm = wrapper.vm as unknown as { getCurrentPackId: () => string };
      expect(vm.getCurrentPackId()).toBe("stone-dungeon");

      wrapper.findComponent(CartographerToolRail).vm.$emit("update:currentPackId", "icy-cave");
      await flushPromises();
      expect(vm.getCurrentPackId()).toBe("icy-cave");

      // Simulate a refetch (e.g. an admin republishing a pack) that reorders
      // the table — this must not force the DM back to whatever is now first.
      mockLibraryRows.value = [
        libraryPack({ pack_id: "icy-cave", name: "Icy Cave", sort_order: 0 }),
        libraryPack({ pack_id: "stone-dungeon", name: "Stone Dungeon", sort_order: 1 }),
      ];
      await flushPromises();
      expect(vm.getCurrentPackId()).toBe("icy-cave");
    });
  });

  it("mounts with a null map (the unsaved-new-map case)", () => {
    const wrapper = mount(MapWorkbench, {
      props: { map: null },
      ...editModeStubs,
    });
    expect(wrapper.exists()).toBe(true);
  });

  it("exposes getters the host reads at Save/Cancel time", () => {
    const wrapper = mount(MapWorkbench, {
      props: { map: baseMap },
      ...editModeStubs,
    });
    const vm = wrapper.vm as unknown as {
      getName: () => string;
      getLayers: () => unknown;
      isDirty: () => boolean;
    };
    expect(vm.getName()).toBe("Test Dungeon");
    expect(vm.getLayers()).toEqual(emptyLayers());
    expect(vm.isDirty()).toBe(false);
  });
  describe("the two tile sets (#1125)", () => {
    async function twoSets() {
      mockLibraryRows.value = [
        libraryPack({ pack_id: "stone-dungeon", name: "Stone Dungeon", sort_order: 0 }),
        libraryPack({ pack_id: "icy-cave", name: "Icy Cave", sort_order: 1 }),
      ];
      const wrapper = mount(MapWorkbench, { props: { map: baseMap }, ...editModeStubs });
      await flushPromises();
      return wrapper;
    }
    const activeSet = (w: Awaited<ReturnType<typeof twoSets>>) => (w.vm as unknown as { getCurrentPackId: () => string }).getCurrentPackId();
    const secondSet = (w: Awaited<ReturnType<typeof twoSets>>) => w.findComponent(CartographerToolRail).props("tileSet")?.secondPackId;

    it("X swaps the active and second sets, so later strokes paint with the new active one", async () => {
      const w = await twoSets();
      expect([activeSet(w), secondSet(w)]).toEqual(["stone-dungeon", "icy-cave"]);
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "x", code: "KeyX" }));
      await flushPromises();
      expect([activeSet(w), secondSet(w)]).toEqual(["icy-cave", "stone-dungeon"]);
    });

    it("choosing the second set from its flyout leaves the active one alone", async () => {
      const w = await twoSets();
      w.findComponent(CartographerToolRail).vm.$emit("update:secondPackId", "stone-dungeon");
      await flushPromises();
      expect(activeSet(w)).toBe("stone-dungeon");
    });

    it("hides the swatches on the Zoning tab, which paints no tiles, and X swaps nothing there", async () => {
      mockLibraryRows.value = [
        libraryPack({ pack_id: "stone-dungeon", name: "Stone Dungeon", sort_order: 0 }),
        libraryPack({ pack_id: "icy-cave", name: "Icy Cave", sort_order: 1 }),
      ];
      const w = mount(MapWorkbench, { props: { map: baseMap, site: siteWithNoImagery }, ...editModeStubs });
      await flushPromises();
      expect(w.findComponent(CartographerToolRail).props("tileSet")).toBeDefined();
      await layerTab(w, "Zoning")?.trigger("click");
      expect(w.findComponent(CartographerToolRail).props("tileSet")).toBeUndefined();
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "x", code: "KeyX" }));
      await flushPromises();
      expect(activeSet(w)).toBe("stone-dungeon");
    });
  });

  describe("the slim bar, rail and slip (17 Oct 2026)", () => {
    it("draws seven families in the order of canvas frame 07, with Erase after the rule", () => {
      const wrapper = mount(MapWorkbench, { props: { map: baseMap }, ...editModeStubs });
      const names = wrapper.findAll('nav[aria-label="Map tools"] button').map((b) => b.attributes("aria-label"));
      expect(names.slice(0, 7)).toEqual(["Select", "Draw", "Walls", "Things", "Terrain", "Notes", "Erase"]);
    });

    it("files every tool in one family, with the keys it always had (#1125 decision 3)", async () => {
      const wrapper = mount(MapWorkbench, { props: { map: baseMap }, ...editModeStubs });
      const nav = wrapper.find('nav[aria-label="Map tools"]');
      const slipTools: Record<string, string[]> = {};
      for (const family of ["Select", "Draw", "Walls", "Terrain", "Notes"]) {
        await nav.find(`[aria-label="${family}"]`).trigger("click");
        slipTools[family] = wrapper.findAll(`[data-slip] [aria-label="${family} tools"] button`).map((b) => b.text());
      }
      expect(slipTools).toEqual({
        Select: ["SelectV", "PanH"],
        Draw: ["BrushB", "RectangleR", "RoomM", "LineL", "FillF", "One tileI"],
        Walls: ["WallW", "DoorD", "WrapJ", "Angled wallN", "FreehandP"],
        Terrain: ["WaterA", "RockS"],
        // Rooms are picked and named on the Zoning tab, so the Drawing has no Space tool (and P picks nothing).
        Notes: ["LabelT", "LinkK"],
      });
    });

    it("files Light beside Place in Things, and U picks it with its own options in the slip (#1125 story 5)", async () => {
      const wrapper = mount(MapWorkbench, { props: { map: baseMap }, ...editModeStubs });
      const area = wrapper.find("canvas").element.parentElement as HTMLElement;
      area.dispatchEvent(new Event("pointerenter"));
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "u", code: "KeyU" }));
      await flushPromises();
      const tools = wrapper.findAll('[data-slip] [aria-label="Things tools"] button').map((b) => b.text());
      expect(tools).toEqual(["PlaceO", "LightU"]);
      const slip = wrapper.find("[data-slip]").text();
      expect(slip).toContain("Bright ft");
      expect(slip).toContain("Dim ft");
      expect(slip).toContain("Flicker");
    });

    it("titles the slip with the family and follows a tool picked in its grid", async () => {
      const wrapper = mount(MapWorkbench, { props: { map: baseMap }, ...editModeStubs });
      const slip = () => wrapper.find("[data-slip]");
      expect(slip().text()).toContain("Select");
      await wrapper.find('nav[aria-label="Map tools"] [aria-label="Terrain"]').trigger("click");
      expect(slip().text()).toContain("Terrain");
      const rock = wrapper.findAll('[data-slip] [aria-label="Terrain tools"] button').find((b) => b.text().startsWith("Rock"));
      await rock?.trigger("click");
      expect(slip().text()).toContain("Paint thick, full-cell rock");
      // The rail still says Terrain: Rock is a tool inside it, not a family of its own.
      expect(wrapper.find('nav[aria-label="Map tools"] [aria-label="Terrain"]').attributes("aria-pressed")).toBe("true");
    });

    it("selects a tool's family when its key is pressed (R lands in Draw)", async () => {
      const wrapper = mount(MapWorkbench, { props: { map: baseMap }, ...editModeStubs });
      const area = wrapper.find("canvas").element.parentElement as HTMLElement;
      area.dispatchEvent(new Event("pointerenter"));
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "r", code: "KeyR" }));
      await flushPromises();
      expect(wrapper.find('nav[aria-label="Map tools"] [aria-label="Draw"]').attributes("aria-pressed")).toBe("true");
      expect(wrapper.find("[data-slip]").text()).toContain("Drag a rectangle of floor");
    });

    // The Drawing's separate "Spaces on this map" drawer is gone: Zoning's list is the one rooms list.
    it("has no Spaces drawer on the Drawing, and the Map menu no longer offers one", async () => {
      const wrapper = mount(MapWorkbench, {
        props: { map: baseMap, site: siteWithNoImagery },
        global: { stubs: { ...editModeStubs.global.stubs, CampaignScopeField: true } },
      });
      await wrapper.findAll("header button").find((b) => b.text() === "Map")?.trigger("click");
      await flushPromises();
      expect([...document.body.querySelectorAll("[role=dialog] button")].some((b) => b.textContent?.includes("Spaces on this map"))).toBe(false);
      expect(wrapper.find("section[aria-label='Zones on this map']").exists()).toBe(false);
    });

    it("opens Zoning's list with the tab, closes it from the drawer, and brings it back from the slip", async () => {
      const wrapper = mount(MapWorkbench, {
        props: { map: baseMap, site: siteWithPicture },
        global: { stubs: { ...editModeStubs.global.stubs, CampaignScopeField: true } },
      });
      expect(wrapper.find("section[aria-label='Zones on this map']").exists()).toBe(true);
      await wrapper.find("[aria-label='Close Zones on this map']").trigger("click");
      expect(wrapper.find("section[aria-label='Zones on this map']").exists()).toBe(false);
      await wrapper.findAll("button").find((b) => b.text() === "Show zones list")?.trigger("click");
      expect(wrapper.find("section[aria-label='Zones on this map']").exists()).toBe(true);
    });

    // D, F and E are Drawing shortcuts as well (door, fill, eraser), so the tab decides who answers.
    it("Z, D, F and E pick Zoning's tools on the Zoning tab only", async () => {
      const wrapper = mount(MapWorkbench, {
        props: { map: baseMap, site: siteWithPicture },
        global: { stubs: { ...editModeStubs.global.stubs, CampaignScopeField: true } },
        attachTo: document.body,
      });
      const pressed = (label: string) => wrapper.find(`nav[aria-label="Map tools"] [aria-label="${label}"]`).attributes("aria-pressed");
      expect(pressed("Zone")).toBe("true");
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "f", code: "KeyF", cancelable: true }));
      await flushPromises();
      expect(pressed("Assign")).toBe("true");
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "e", code: "KeyE", cancelable: true }));
      await flushPromises();
      expect(pressed("Erase")).toBe("true");

      // Back on the Drawing: Zoning's keys did not pick the Drawing's tools behind the DM's back…
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "2", code: "Digit2", cancelable: true }));
      await flushPromises();
      expect(tool(wrapper, "Zone")).toBe(false);
      expect(wrapper.find('nav[aria-label="Map tools"] [aria-label="Select"]').attributes("aria-pressed")).toBe("true");
      // …and the same letter is the Drawing's own again (E is its eraser).
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "e", code: "KeyE", cancelable: true }));
      await flushPromises();
      expect(wrapper.find('nav[aria-label="Map tools"] [aria-label="Erase"]').attributes("aria-pressed")).toBe("true");
      wrapper.unmount();
    });

    it("shows each tab's key beside its name", () => {
      const wrapper = mount(MapWorkbench, { props: { map: baseMap, site: siteWithNoImagery }, ...editModeStubs });
      const keys = wrapper.findAll('[aria-label="Map layer"] button').map((b) => b.findAll("span").map((span) => span.text()));
      expect(keys).toEqual([["Base image", "1"], ["Drawing", "2"], ["Zoning", "3"]]);
    });

    it("opens the Place catalogue with its tool and puts it away with the next one", async () => {
      const wrapper = mount(MapWorkbench, {
        props: { map: baseMap },
        global: { stubs: { ...editModeStubs.global.stubs, CartographerPlaceCatalog: true } },
      });
      await wrapper.find('nav[aria-label="Map tools"] [aria-label="Things"]').trigger("click");
      expect(wrapper.find("section[aria-label='Place']").exists()).toBe(true);
      await wrapper.find('nav[aria-label="Map tools"] [aria-label="Draw"]').trigger("click");
      expect(wrapper.find("section[aria-label='Place']").exists()).toBe(false);
    });

    it("hands the host the name and a setter through bar-start, and a rename is an unsaved change", async () => {
      const wrapper = mount(MapWorkbench, {
        props: { map: baseMap },
        slots: {
          "bar-start": (slot: { mapName: string; setName: (v: string) => void }) =>
            h("button", { class: "rename", onClick: () => slot.setName(`${slot.mapName}!`) }, slot.mapName),
          "bar-end": () => h("span", { class: "host-end" }, "end"),
        },
        ...editModeStubs,
      });
      expect(wrapper.find(".host-end").exists()).toBe(true);
      const vm = wrapper.vm as unknown as { getName: () => string; isDirty: () => boolean };
      expect(vm.isDirty()).toBe(false);
      await wrapper.find(".rename").trigger("click");
      expect(vm.getName()).toBe("Test Dungeon!");
      expect(vm.isDirty()).toBe(true);
    });

    it("does not call a rename to the same name an unsaved change", async () => {
      const wrapper = mount(MapWorkbench, {
        props: { map: baseMap },
        slots: {
          "bar-start": (slot: { mapName: string; setName: (v: string) => void }) =>
            h("button", { class: "same-name", onClick: () => slot.setName(slot.mapName) }, slot.mapName),
        },
        ...editModeStubs,
      });
      const vm = wrapper.vm as unknown as { isDirty: () => boolean };
      await wrapper.find(".same-name").trigger("click");
      expect(vm.isDirty()).toBe(false);
    });

    it("shows the host's save state in the bar", () => {
      const wrapper = mount(MapWorkbench, { props: { map: baseMap, saveState: "Saving…" }, ...editModeStubs });
      expect(wrapper.find("header").text()).toContain("Saving…");
    });
  });

  it("keeps the map's light level: edited from the bar's Light control, an unsaved change, restored by resetEdits", async () => {
    const wrapper = mount(MapWorkbench, {
      props: { map: { ...baseMap, darkness: "dim" } },
      global: { stubs: { CampaignScopeField: true } },
    });
    const vm = wrapper.vm as unknown as {
      getDarkness: () => string;
      isDirty: () => boolean;
      resetEdits: () => void;
    };
    expect(vm.getDarkness()).toBe("dim");
    await wrapper.findAll("header button").find((b) => b.text() === "Map")?.trigger("click");
    const dark = [...document.body.querySelectorAll("[role=dialog] button")].find((b) => b.textContent === "Dark");
    expect(dark).toBeDefined();
    (dark as HTMLElement).click();
    await flushPromises();
    expect(vm.getDarkness()).toBe("dark");
    expect(vm.isDirty()).toBe(true);
    vm.resetEdits();
    expect(vm.getDarkness()).toBe("dim");
    expect(vm.isDirty()).toBe(false);
  });

  // Map Table frame 18: tabs, the Grid switch and the keys.
  describe("tabs, grid and keys (Map Table frame 18)", () => {
    const key = (k: string, code: string, init: KeyboardEventInit = {}) =>
      window.dispatchEvent(new KeyboardEvent("keydown", { key: k, code, ...init }));
    const siteMount = () =>
      mount(MapWorkbench, { props: { map: baseMap, site: siteWithNoImagery }, ...editModeStubs });

    it("1, 2 and 3 switch Base image, Drawing and Zoning, and do nothing while a number is typed into a field", async () => {
      const w = siteMount();
      key("3", "Digit3");
      await flushPromises();
      expect(tool(w, "Zone")).toBe(true);
      key("2", "Digit2");
      await flushPromises();
      expect(tool(w, "Draw")).toBe(true);
      key("1", "Digit1");
      await flushPromises();
      expect(tool(w, "Draw")).toBe(false); // the Base image tab has no tool rail

      const input = document.createElement("input");
      document.body.appendChild(input);
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "2", code: "Digit2", bubbles: true }));
      input.remove();
      await flushPromises();
      expect(tool(w, "Draw")).toBe(false);
    });

    it("1, 2 and 3 do nothing in the standalone Cartographer, which has only the Drawing", async () => {
      const w = mount(MapWorkbench, { props: { map: baseMap }, ...editModeStubs });
      key("3", "Digit3");
      await flushPromises();
      expect(tool(w, "Draw")).toBe(true);
    });

    it("G hides the grid and shows it again, and the Grid button follows", async () => {
      const w = siteMount();
      expect(w.findComponent({ name: "CartographerGridControl" }).props("shown")).toBe(true);
      key("g", "KeyG");
      await flushPromises();
      expect(w.findComponent({ name: "CartographerGridControl" }).props("shown")).toBe(false);
      key("g", "KeyG");
      await flushPromises();
      expect(w.findComponent({ name: "CartographerGridControl" }).props("shown")).toBe(true);
    });

    it("J picks the Wrap tool, which gave X to the tile-set swap", async () => {
      const w = mount(MapWorkbench, { props: { map: baseMap }, ...editModeStubs });
      key("j", "KeyJ");
      await flushPromises();
      expect(w.find("[data-slip]").text()).toContain("Walls");
      expect(w.find('[data-slip] [aria-label="Walls tools"] [aria-pressed="true"]').text()).toContain("Wrap");
    });
  });
});
