import { describe, it, expect, beforeEach, vi } from "vitest";
import { nextTick, ref } from "vue";
import type { CellKey, DungeonMap } from "@/types/dungeonMap.types";
import type { DerivedStructure } from "@/cartographer/public/lib/structure.types";
import type { PublishPlan } from "@/cartographer/lib/publish";

// #972: Publish to Atlas writes a table at a time. These tests pin the request
// shape for a plan that creates, binds, reshapes and orphans spaces and adds
// ways and placements: one insert per table, the door reconcile once, one
// batched embed, one refresh. The call order is recorded so the table order
// (rooms, regions, doors, placements, then the rev claim) cannot drift, which
// matters because the database guards look each parent up.

const mocks = vi.hoisted(() => ({
  /** Null lets the real planPublish run. */
  plan: null as PublishPlan | null,
  placementHolders: null as unknown as { value: string[] },
  order: [] as string[],
  insertLocations: vi.fn(),
  insertRegions: vi.fn(),
  updateRegions: vi.fn(),
  insertDoors: vi.fn(),
  updateDoors: vi.fn(),
  insertPlacements: vi.fn(),
  updatePlacements: vi.fn(),
  reconcile: vi.fn(),
  embed: vi.fn(),
  invalidate: vi.fn(),
  updateDrawing: vi.fn(),
  updateLocation: vi.fn(),
  snapshot: null as unknown,
  passes: [] as (string | undefined)[],
  omits: [] as (boolean | undefined)[],
  uploads: [] as (string | undefined)[],
  failStandUpload: false,
  emptyStandUpload: false,
  emptyLiveUpload: false,
  user: { id: "user-1" } as { id: string } | null,
  previous: { map_layer_url: "https://cdn/old.webp", map_layer_stand_url: "https://cdn/old-stand.webp", map_layer_stand_live_url: null as string | null },
  covers: [] as unknown[],
  dimsCovers: [] as unknown[],
  picture: { map_url: null as string | null, grid_calibration: null as unknown },
  measure: vi.fn(),
  release: vi.fn(),
}));

vi.mock("@tanstack/vue-query", () => ({ useQueryClient: () => ({ invalidateQueries: mocks.invalidate }) }));
vi.mock("@/cartographer/lib/bake", () => ({
  bakeMaps: async (_m: unknown, _r: unknown, _d: unknown, images: { pass?: string; omitLive?: boolean; cover?: unknown }[]) =>
    images.map((options) => {
      mocks.covers.push(options.cover);
      mocks.passes.push(options.pass);
      mocks.omits.push(options.omitLive);
      return new Blob();
    }),
  computeBakedDimensions: (_m: unknown, _d: unknown, _p: unknown, cover: unknown) => {
    mocks.dimsCovers.push(cover);
    return { cols: 4, rows: 3, originCellX: -2, originCellY: -3 };
  },
}));
vi.mock("@/lib/measureImage", () => ({ measureImage: mocks.measure }));
const SNAPSHOT = { version: 2, darkness: "daylight", groups: [], lights: [], sprites: [], walls: [], doors: [], solid: [] };
const SWAYING = { ...SNAPSHOT, sprites: [{ url: "https://cdn/tree.webp", x: 1, y: 1, w: 1, h: 1, rotation: 0, sway: { amount: 3, speed: 1, phase: 0 } }] };
const LEAF = { url: "https://cdn/leaf.webp", hingeX: 0.25, hingeY: 0.5, openDegrees: 80 };
const DOORS = { ...SNAPSHOT, doors: [{ edge: "1,1:N", open: false, leaf: LEAF }, { edge: "2,1:W", open: true, leaf: null }] };
vi.mock("@/cartographer/lib/mapLive", () => ({ buildMapLive: () => mocks.snapshot }));
vi.mock("@/lib/storage", () => ({
  contentAddressedName: async () => "abc123",
  releaseStoredUrl: mocks.release,
  uploadToBucket: async ({ path }: { path?: string }) => {
    mocks.uploads.push(path);
    if (mocks.failStandUpload && path?.endsWith("-stand.webp")) throw new Error("stand upload broke");
    if (mocks.emptyStandUpload && path?.endsWith("-stand.webp")) return null;
    if (mocks.emptyLiveUpload && path?.endsWith("-stand-live.webp")) return null;
    if (path?.endsWith("-stand-live.webp")) return "https://cdn/stand-live.webp";
    return path ? "https://cdn/stand.webp" : "https://cdn/x.webp";
  },
}));
vi.mock("@/lib/supabase", () => ({ getCurrentUser: () => mocks.user }));
vi.mock("@/lib/queueEmbeddings", () => ({ queueEmbeddingsInBackground: mocks.embed }));
vi.mock("@/cartographer/lib/publish", async (importActual) => {
  const actual = await importActual<typeof import("@/cartographer/lib/publish")>();
  return { ...actual, planPublish: (input: Parameters<typeof actual.planPublish>[0]) => mocks.plan ?? actual.planPublish(input) };
});
vi.mock("@/cartographer/composables/usePublishedSites", () => ({ usePublishedSites: () => ({ data: ref([]) }) }));
vi.mock("@/composables/locations/useSiteDoors", () => ({ useSiteDoors: () => ({ data: ref([]) }) }));
vi.mock("@/composables/locations/useSitePlacements", () => ({
  useSitePlacements: (ids: { value: string[] }) => {
    mocks.placementHolders = ids;
    return { data: ref([]) };
  },
}));
vi.mock("@/composables/locations/useLocations", () => ({
  useAllLocations: () => ({ data: ref([]) }),
  useLocations: () => ({ data: ref([]) }),
  useLocation: () => ({
    data: ref({
      id: "site-1",
      location_type: "dungeon",
      campaign_id: "camp-1",
      ...mocks.previous,
      ...mocks.picture,
    }),
  }),
  useUpdateLocation: () => ({ mutateAsync: mocks.updateLocation }),
  useUpdateLocationDrawing: () => ({ mutateAsync: mocks.updateDrawing }),
  insertLocations: mocks.insertLocations,
}));
vi.mock("@/composables/locations/useLocationMapRegions", () => ({
  useLocationMapRegions: () => ({ data: ref([]) }),
  insertLocationMapRegions: mocks.insertRegions,
  updateLocationMapRegions: mocks.updateRegions,
  reconcileSiteDoorEndpoints: mocks.reconcile,
}));
vi.mock("@/composables/locations/useLocationDoors", () => ({
  insertLocationDoors: mocks.insertDoors,
  updateLocationDoors: mocks.updateDoors,
}));
vi.mock("@/composables/locations/useLocationPlacements", () => ({
  insertLocationPlacements: mocks.insertPlacements,
  updateLocationPlacements: mocks.updatePlacements,
}));

const { useMapPublish } = await import("@/cartographer/composables/useMapPublish");

// An own trap id is a uuid; anything else reads as a library slug.
const TRAP_UUID = "5b0e2f0e-8f7d-4d57-9a53-1d6f3a8f2c11";
const space = (key: string) => ({ key, cells: [`${key},0` as CellKey], signature: `sig-${key}`, outline: [[0, 0], [1, 0], [1, 1]] as [number, number][], nameSource: null });
const region = (id: string, spaceId: string) => ({ id, space_location_id: spaceId });

function setup() {
  const publisher = useMapPublish({
    map: () => ({ id: "map-1", rev: 7, layers: {} }) as unknown as DungeonMap,
    runtimes: () => new Map(), dressing: () => new Map(), loadDressing: async () => new Map(),
    glyphs: () => ({}),
    structure: () => ({}) as unknown as DerivedStructure,
  });
  publisher.targetSiteId.value = "site-1";
  return publisher;
}

describe("useMapPublish.publish", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.order.length = 0;
    mocks.passes.length = 0;
    mocks.omits.length = 0;
    mocks.covers.length = 0;
    mocks.dimsCovers.length = 0;
    mocks.picture = { map_url: null, grid_calibration: null };
    mocks.measure.mockReset();
    mocks.snapshot = SNAPSHOT;
    mocks.uploads.length = 0;
    mocks.failStandUpload = false;
    mocks.emptyStandUpload = false;
    mocks.user = { id: "user-1" };
    mocks.previous = { map_layer_url: "https://cdn/old.webp", map_layer_stand_url: "https://cdn/old-stand.webp", map_layer_stand_live_url: null };
    mocks.release.mockResolvedValue("deleted");
    const record = (name: string) => async () => void mocks.order.push(name);
    mocks.updateDrawing.mockImplementation(record("drawing"));
    mocks.insertLocations.mockImplementation(record("rooms"));
    mocks.insertRegions.mockImplementation(record("regions"));
    mocks.updateRegions.mockImplementation(record("regions:update"));
    mocks.reconcile.mockImplementation(record("reconcile"));
    mocks.insertDoors.mockImplementation(record("doors"));
    mocks.updateDoors.mockImplementation(record("doors:update"));
    mocks.insertPlacements.mockImplementation(record("placements"));
    mocks.updatePlacements.mockImplementation(record("placements:update"));
    mocks.updateLocation.mockImplementation(record("rev"));
    mocks.plan = {
      spaces: [
        { kind: "create", space: space("s:a"), proposedName: "Hall" },
        { kind: "create", space: space("s:b"), proposedName: "Cellar" },
        { kind: "bind", space: space("s:c"), spaceId: "room-c" },
        { kind: "update", space: space("s:d"), region: region("reg-d", "room-d"), before: 1, after: 2, reason: "shape" },
        { kind: "skip", space: space("s:e"), region: region("reg-e", "room-e") },
        { kind: "orphan", region: region("reg-o", "room-o") },
      ],
      ways: [
        { kind: "create", way: { kind: "door", edgeKey: "0,0:N" }, fromSpaceId: "created:s:a", toSpaceId: "created:s:b" },
        { kind: "create", way: { kind: "arch", edgeKey: "1,0:N" }, fromSpaceId: "created:s:b", toSpaceId: "room-c" },
        { kind: "update", way: { kind: "arch", edgeKey: "2,0:N" }, door: { id: "door-1" }, before: "door", after: "arch" },
      ],
      placements: [
        {
          kind: "create",
          link: { cellKey: "0,0" },
          target: { kind: "trap", id: TRAP_UUID },
          spaceRef: { kind: "created", spaceKey: "s:a" },
        },
        { kind: "reanchor", placement: { id: "pl-1", source_cell_key: "9,9" }, spaceRef: { kind: "existing", spaceId: "room-c" } },
      ],
      summary: {},
    } as unknown as PublishPlan;
  });

  it("writes the live snapshot with the Drawing (#1073)", async () => {
    const { publish } = setup();
    await publish();
    expect(mocks.updateDrawing.mock.calls[0]![0]).toMatchObject({ mapLive: SNAPSHOT });
  });

  // A 100 x 50 px picture at 10 cells across is 10 x 5 cells; origin cell (4, 6) at the image's top-left (pct 0)
  // puts it on cells x 4..13, y 6..10 (pictureCellBounds floors the left/top and ceils the right/bottom, minus one).
  const CALIBRATED = {
    map_url: "https://cdn/picture.webp",
    grid_calibration: { cells_per_image_width: 10, origin_x_pct: 0, origin_y_pct: 0, origin_cell_x: 4, origin_cell_y: 6 },
  };
  const PICTURE_BOX = { minX: 4, minY: 6, maxX: 13, maxY: 10 };

  it("frames the Drawing to cover the Picture: the same box reaches the dimensions and every bake", async () => {
    mocks.picture = CALIBRATED;
    mocks.measure.mockResolvedValue({ width: 100, height: 50 });
    mocks.snapshot = SWAYING; // three bakes
    await setup().publish();
    expect(mocks.dimsCovers).toContainEqual(PICTURE_BOX);
    expect(mocks.covers).toEqual([PICTURE_BOX, PICTURE_BOX, PICTURE_BOX]);
  });

  it("writes the calibration from the dimensions the cover produced", async () => {
    mocks.picture = CALIBRATED;
    mocks.measure.mockResolvedValue({ width: 100, height: 50 });
    await setup().publish();
    // The mocked dims are 4 columns by 3 rows at origin (-2,-3); the percentages stay 0. The bake is 3/4 as tall as wide,
    // and that shape is what the server reads to know where the map ends.
    expect(mocks.updateDrawing.mock.calls[0]![0].mapLayerCalibration).toEqual({
      cells_per_image_width: 4, origin_x_pct: 0, origin_y_pct: 0, origin_cell_x: -2, origin_cell_y: -3, image_height_over_width: 0.75,
    });
  });

  it("bakes with no cover when the site has a picture but no calibration, and never measures it", async () => {
    mocks.picture = { map_url: "https://cdn/picture.webp", grid_calibration: null };
    await setup().publish();
    expect(mocks.covers).toEqual([null, null]);
    expect(mocks.measure).not.toHaveBeenCalled();
  });

  it("a picture that cannot be loaded does not block the publish: it bakes with no cover and warns", async () => {
    mocks.picture = CALIBRATED;
    mocks.measure.mockRejectedValue(new Error("The picture could not be loaded."));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await setup().publish();
    expect(mocks.covers).toEqual([null, null]);
    expect(mocks.updateDrawing).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("could not be measured"), "The picture could not be loaded.");
    warn.mockRestore();
  });

  it("bakes the ground and the standing half and writes both urls", async () => {
    const { publish } = setup();
    await publish();
    expect(mocks.passes).toEqual(["ground", "standing"]);
    expect(mocks.uploads[1]).toMatch(/^user-1\/.+-stand\.webp$/);
    expect(mocks.updateDrawing.mock.calls[0]![0]).toMatchObject({
      mapLayerUrl: "https://cdn/x.webp",
      mapLayerStandUrl: "https://cdn/stand.webp",
      mapLayerStandLiveUrl: null,
    });
  });

  it("bakes a third image without the swaying props when the snapshot has sprites", async () => {
    mocks.snapshot = SWAYING;
    const { publish } = setup();
    await publish();
    expect(mocks.passes).toEqual(["ground", "standing", "standing"]);
    expect(mocks.omits).toEqual([undefined, undefined, true]);
    expect(mocks.uploads[2]).toMatch(/^user-1\/.+-stand-live\.webp$/);
    expect(mocks.updateDrawing.mock.calls[0]![0]).toMatchObject({
      mapLayerStandUrl: "https://cdn/stand.webp",
      mapLayerStandLiveUrl: "https://cdn/stand-live.webp",
    });
  });

  it("bakes the third image for a snapshot with only a door leaf, and not for doors with no art", async () => {
    mocks.snapshot = { ...DOORS, doors: [{ edge: "2,1:W", open: true, leaf: null }] };
    await setup().publish();
    expect(mocks.passes).toEqual(["ground", "standing"]);
    mocks.passes.length = 0;
    mocks.omits.length = 0;
    mocks.snapshot = DOORS;
    await setup().publish();
    expect(mocks.passes).toEqual(["ground", "standing", "standing"]);
    expect(mocks.omits).toEqual([undefined, undefined, true]);
  });

  // Bug: the browser deleting the replaced images itself could take a file a campaign copy of the site still names.
  it("deletes nothing itself when the publish succeeds: the replaced images are the server's to release", async () => {
    const { publish } = setup();
    await publish();
    expect(mocks.updateDrawing).toHaveBeenCalledTimes(1);
    expect(mocks.release).not.toHaveBeenCalled();
  });

  it("a failed upload releases the ones that landed, writes nothing and reports the error", async () => {
    mocks.failStandUpload = true;
    const { publish, review } = setup();
    await publish();
    expect(mocks.release.mock.calls).toEqual([["https://cdn/x.webp"]]);
    expect(mocks.updateDrawing).not.toHaveBeenCalled();
    expect(review.value.error).toBe("stand upload broke");
  });

  it("a failed Drawing write releases the new images, which the server refuses if the site names them", async () => {
    mocks.updateDrawing.mockRejectedValueOnce({ message: "drawing broke" });
    const { publish, review } = setup();
    await publish();
    expect(mocks.release.mock.calls).toEqual([["https://cdn/x.webp"], ["https://cdn/stand.webp"]]);
    expect(review.value.error).toBe("drawing broke");
  });

  it("writes one request per table, in table order, and the rev claim last", async () => {
    const { publish } = setup();
    await publish();

    for (const fn of [mocks.insertLocations, mocks.insertRegions, mocks.updateRegions, mocks.insertDoors, mocks.updateDoors, mocks.insertPlacements, mocks.updatePlacements]) {
      expect(fn).toHaveBeenCalledTimes(1);
    }
    // Inserts and updates of one table run side by side, so only the order
    // between tables is pinned.
    const tableOf = (step: string) => step.replace(":update", "");
    const tables = mocks.order.map(tableOf).filter((t, i, all) => all.indexOf(t) === i);
    expect(tables).toEqual(["drawing", "rooms", "regions", "reconcile", "doors", "placements", "rev"]);
  });

  it("mints each created room's id once and uses it for the region, way and placement", async () => {
    const { publish } = setup();
    await publish();

    const rooms = mocks.insertLocations.mock.calls[0]![0] as { id: string; name: string; parent_id: string; campaign_id: string }[];
    expect(rooms.map((r) => r.name)).toEqual(["Hall", "Cellar"]);
    expect(rooms.every((r) => r.parent_id === "site-1" && r.campaign_id === "camp-1")).toBe(true);
    const [hall, cellar] = rooms.map((r) => r.id);

    const regions = mocks.insertRegions.mock.calls[0]![0] as { space_location_id: string }[];
    expect(regions.map((r) => r.space_location_id)).toEqual([hall, cellar, "room-c"]);

    const doors = mocks.insertDoors.mock.calls[0]![0] as { from_location_id: string; to_location_id: string }[];
    expect(doors).toEqual([
      expect.objectContaining({ from_location_id: hall, to_location_id: cellar }),
      expect.objectContaining({ from_location_id: cellar, to_location_id: "room-c" }),
    ]);

    const placements = mocks.insertPlacements.mock.calls[0]![0] as { location_id: string; trap_id: string }[];
    expect(placements).toEqual([expect.objectContaining({ location_id: hall, trap_id: TRAP_UUID })]);
  });

  // The database holds an edge key and a segment together by a CHECK: a wall id must carry its line, a grid edge must not.
  describe("door lines", () => {
    const LINE: [[number, number], [number, number]] = [[0.6, -0.2], [1.4, 1.2]];
    const gridLine: [[number, number], [number, number]] = [[0, 0], [1, 0]];

    function onlyWays(ways: unknown[]): void {
      mocks.plan = { spaces: [], ways, placements: [], summary: {} } as unknown as PublishPlan;
    }

    it("writes the segment for a wall id and none for a grid edge", async () => {
      onlyWays([
        { kind: "create", way: { kind: "door", edgeKey: "wall-uuid", segment: LINE }, fromSpaceId: "room-a", toSpaceId: "room-b" },
        { kind: "create", way: { kind: "door", edgeKey: "0,0:N", segment: gridLine }, fromSpaceId: "room-a", toSpaceId: "room-b" },
      ]);
      await setup().publish();
      const doors = mocks.insertDoors.mock.calls[0]![0] as { edge_key: string; segment: unknown }[];
      expect(doors.map((d) => [d.edge_key, d.segment])).toEqual([["wall-uuid", LINE], ["0,0:N", null]]);
    });

    it("writes a door the plan marked as leading out, so the street door is not left going nowhere (#1468)", async () => {
      const way = { kind: "door", edgeKey: "0,0:N", segment: gridLine };
      onlyWays([{ kind: "create", way, fromSpaceId: "room-a", toSpaceId: null, leadsOut: true }]);
      await setup().publish();
      expect(mocks.insertDoors.mock.calls[0]![0]).toEqual([expect.objectContaining({ to_location_id: null, leads_out: true })]);
    });

    it("writes a null far end for a way with one room beside it", async () => {
      onlyWays([{ kind: "create", way: { kind: "door", edgeKey: "0,0:N", segment: gridLine }, fromSpaceId: "room-a", toSpaceId: null }]);
      await setup().publish();
      const doors = mocks.insertDoors.mock.calls[0]![0] as { from_location_id: string; to_location_id: string | null }[];
      expect(doors).toEqual([expect.objectContaining({ from_location_id: "room-a", to_location_id: null })]);
    });

    it("writes nothing for a way with no room beside it", async () => {
      onlyWays([{ kind: "no-room", way: { kind: "door", edgeKey: "wall-uuid", segment: LINE, fromKey: null, toKey: null } }]);
      await setup().publish();
      expect(mocks.insertDoors.mock.calls[0]![0]).toEqual([]);
    });
  });

  // A published room is drawn along its walls' outline in the Atlas and on the player's plan; squares alone are a staircase.
  it("writes each published room's outline with its squares", async () => {
    const { publish } = setup();
    await publish();
    const regions = mocks.insertRegions.mock.calls[0]![0] as { vertices: unknown }[];
    expect(regions.map((r) => r.vertices)).toEqual([[[0, 0], [1, 0], [1, 1]], [[0, 0], [1, 0], [1, 1]], [[0, 0], [1, 0], [1, 1]]]);
  });

  it("writes a library trap or feature into its library column, not the uuid one", async () => {
    mocks.plan = {
      spaces: [{ kind: "bind", space: space("s:c"), spaceId: "room-c" }],
      ways: [],
      placements: [
        { kind: "create", link: { cellKey: "0,0" }, target: { kind: "trap", id: "grimoire_hidden_pit" }, spaceRef: { kind: "existing", spaceId: "room-c" } },
        { kind: "create", link: { cellKey: "1,0" }, target: { kind: "dungeon_feature", id: "grimoire_altar" }, spaceRef: { kind: "existing", spaceId: "room-c" } },
      ],
      summary: {},
    } as unknown as PublishPlan;
    const { publish } = setup();
    await publish();

    expect(mocks.insertPlacements.mock.calls[0]![0]).toEqual([
      { location_id: "room-c", library_trap_id: "grimoire_hidden_pit", source_cell_key: "0,0" },
      { location_id: "room-c", library_dungeon_feature_id: "grimoire_altar", source_cell_key: "1,0" },
    ]);
  });

  it("batches updates without hooks: orphan and reshape, door kind, re-anchor", async () => {
    const { publish } = setup();
    await publish();

    expect(mocks.updateRegions.mock.calls[0]![0]).toEqual([
      // A reshaped room is rewritten with the outline of its new walls; an orphaned one loses both.
      { id: "reg-d", update: { cells: ["s:d,0"], vertices: [[0, 0], [1, 0], [1, 1]], cell_signature: "sig-s:d" } },
      { id: "reg-o", update: { cells: [], vertices: null, cell_signature: null } },
    ]);
    expect(mocks.updateDoors.mock.calls[0]![0]).toEqual([
      { id: "door-1", update: { door_kind: "arch", derived_from: "publish" } },
    ]);
    expect(mocks.updatePlacements.mock.calls[0]![0]).toEqual([
      { id: "pl-1", update: { location_id: "room-c", source_cell_key: "9,9" } },
    ]);
  });

  it("reconciles door endpoints once, embeds the new rooms once, and refreshes once", async () => {
    const { publish, open } = setup();
    open.value = true;
    await publish();
    await nextTick();

    expect(mocks.reconcile).toHaveBeenCalledTimes(1);
    expect(mocks.reconcile).toHaveBeenCalledWith("site-1");
    const rooms = mocks.insertLocations.mock.calls[0]![0] as { id: string }[];
    expect(mocks.embed).toHaveBeenCalledTimes(1);
    expect(mocks.embed).toHaveBeenCalledWith("location", rooms.map((r) => r.id));
    expect(mocks.invalidate).toHaveBeenCalledTimes(6);
    expect(open.value).toBe(false);
  });

  it("skips the reconcile when no region was written", async () => {
    mocks.plan = { spaces: [{ kind: "skip", space: space("s:e"), region: region("reg-e", "room-e") }], ways: [], placements: [], summary: {} } as unknown as PublishPlan;
    const { publish } = setup();
    await publish();
    expect(mocks.reconcile).not.toHaveBeenCalled();
    expect(mocks.insertLocations).toHaveBeenCalledTimes(1);
    expect(mocks.embed).toHaveBeenCalledWith("location", []);
  });

  it("a failed table write stops there, claims no rev, reports the error and still refreshes", async () => {
    mocks.insertDoors.mockRejectedValueOnce({ message: "doors broke" });
    const { publish, review } = setup();
    await publish();

    expect(mocks.insertPlacements).not.toHaveBeenCalled();
    expect(mocks.updateLocation).not.toHaveBeenCalled();
    expect(review.value.error).toBe("doors broke");
    expect(review.value.publishing).toBe(false);
    expect(mocks.invalidate).toHaveBeenCalledTimes(6);
  });

  it("a quota rejection on the rooms is reported as the paywall, not an error string", async () => {
    mocks.insertLocations.mockRejectedValueOnce({ message: "quota_exceeded" });
    const { publish, review } = setup();
    await publish();

    expect(review.value.quotaExceeded).toBe(true);
    expect(review.value.error).toBeNull();
    expect(mocks.insertRegions).not.toHaveBeenCalled();
  });
});

describe("useMapPublish.publish guards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.snapshot = SNAPSHOT;
    mocks.uploads.length = 0;
    mocks.failStandUpload = false;
    mocks.emptyStandUpload = false;
    mocks.emptyLiveUpload = false;
    mocks.user = { id: "user-1" };
    mocks.previous = { map_layer_url: "https://cdn/old.webp", map_layer_stand_url: "https://cdn/old-stand.webp", map_layer_stand_live_url: null };
    mocks.release.mockResolvedValue("deleted");
    for (const m of [mocks.updateDrawing, mocks.insertLocations, mocks.insertRegions, mocks.updateRegions, mocks.reconcile, mocks.insertDoors, mocks.updateDoors, mocks.insertPlacements, mocks.updatePlacements, mocks.updateLocation]) {
      m.mockResolvedValue(undefined);
    }
    mocks.plan = {
      spaces: [{ kind: "update", space: space("s:d"), region: region("reg-d", "room-d"), before: 1, after: 2, reason: "shape" }],
      ways: [], placements: [], summary: {},
    } as unknown as PublishPlan;
  });

  it("a second click while a publish is running writes nothing more", async () => {
    let release!: () => void;
    mocks.updateDrawing.mockReturnValueOnce(new Promise<void>((resolve) => { release = resolve; }));
    const { publish } = setup();
    const first = publish();
    await vi.waitFor(() => expect(mocks.updateDrawing).toHaveBeenCalledTimes(1));
    await publish();
    release();
    await first;
    expect(mocks.updateDrawing).toHaveBeenCalledTimes(1);
    expect(mocks.updateLocation).toHaveBeenCalledTimes(1);
  });

  it("publishes nothing without a target site", async () => {
    const publisher = setup();
    publisher.targetSiteId.value = "";
    await publisher.publish();
    expect(mocks.uploads).toEqual([]);
    expect(mocks.updateDrawing).not.toHaveBeenCalled();
  });

  it("publishes nothing for no one signed in, and does not refresh a site it never touched", async () => {
    mocks.user = null;
    const { publish, review } = setup();
    await publish();
    expect(review.value.error).toBe("Not authenticated");
    expect(mocks.updateDrawing).not.toHaveBeenCalled();
    expect(mocks.invalidate).not.toHaveBeenCalled();
  });

  it("an upload that comes back without a url is treated as failed: what landed is released and the site is untouched", async () => {
    mocks.emptyStandUpload = true;
    const { publish, review } = setup();
    await publish();
    expect(review.value.error).toBe("Upload failed");
    expect(mocks.release).toHaveBeenCalledTimes(1);
    expect(mocks.updateDrawing).not.toHaveBeenCalled();
    expect(mocks.invalidate).not.toHaveBeenCalled();
  });

  it("treats a missing third image as a failed publish when the snapshot needs one", async () => {
    mocks.snapshot = SWAYING;
    mocks.emptyLiveUpload = true;
    const { publish, review } = setup();
    await publish();
    expect(review.value.error).toBe("Upload failed");
    expect(mocks.updateDrawing).not.toHaveBeenCalled();
  });

  it("a reshaped room alone is enough to reconcile the doors", async () => {
    const { publish } = setup();
    await publish();
    expect(mocks.updateRegions).toHaveBeenCalledTimes(1);
    expect(mocks.reconcile).toHaveBeenCalledTimes(1);
  });
});

// A battle map cut from a town: the buildings are drawn, but only the picked ones are rooms.
describe("useMapPublish on a rooms-on-ask map", () => {
  const STRUCTURE: DerivedStructure = {
    spaces: [{ ...space("s:a"), name: null }, { ...space("s:b"), name: null }],
    ways: [{ edgeKey: "0,0:N", segment: [[0, 0], [1, 0]], kind: "door", fromKey: "s:a", toKey: "s:b" }],
    stairs: [],
    links: [{ cellKey: "s:a,0" as CellKey, spaceKey: "s:a", metadata: { trap_id: TRAP_UUID } }],
  };

  function cut(roomsOnAsk: boolean) {
    const publisher = useMapPublish({
      map: () => ({ id: "map-1", rev: 7, layers: { ...(roomsOnAsk && { roomsOnAsk: true }) } }) as unknown as DungeonMap,
      runtimes: () => new Map(), dressing: () => new Map(), loadDressing: async () => new Map(),
      glyphs: () => ({}),
      structure: () => STRUCTURE,
    });
    publisher.targetSiteId.value = "site-1";
    return publisher;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.plan = null;
    mocks.snapshot = SNAPSHOT;
    mocks.user = { id: "user-1" };
    mocks.failStandUpload = false;
    mocks.emptyStandUpload = false;
    for (const m of [mocks.updateDrawing, mocks.insertLocations, mocks.insertRegions, mocks.updateRegions, mocks.reconcile, mocks.insertDoors, mocks.updateDoors, mocks.insertPlacements, mocks.updatePlacements, mocks.updateLocation]) {
      m.mockResolvedValue(undefined);
    }
  });

  it("publishing makes no room, region or door of an unpicked building, and prepares its trap on the site", async () => {
    const { publish, review } = cut(true);
    await publish();
    expect(review.value.error).toBeNull();
    expect(mocks.insertLocations.mock.calls[0]![0]).toEqual([]);
    expect(mocks.insertRegions.mock.calls[0]![0]).toEqual([]);
    expect(mocks.insertDoors.mock.calls[0]![0]).toEqual([]);
    expect(mocks.insertPlacements.mock.calls[0]![0]).toEqual([expect.objectContaining({ location_id: "site-1" })]);
    expect(mocks.updateLocation).toHaveBeenCalledTimes(1);
  });

  // Without the site's own rows, the trap prepared on it last time looks missing and is prepared again.
  it("reads the site's own placements back, on a map with or without rooms on ask", () => {
    cut(true);
    expect(mocks.placementHolders.value).toEqual(["site-1"]);
    cut(false);
    expect(mocks.placementHolders.value).toEqual(["site-1"]);
  });
});

describe("useMapPublish review before the editor mounts", () => {
  it("asks for no structure while there is no map yet, and reviews nothing", () => {
    // The Cartographer's header reads the review while the page renders, before the editor below it mounts, and its
    // `map` answers null until then: the review must not reach for the editor's structure in that gap.
    const structure = vi.fn(() => ({}) as unknown as DerivedStructure);
    const publisher = useMapPublish({
      map: () => null,
      runtimes: () => new Map(), dressing: () => new Map(), loadDressing: async () => new Map(),
      glyphs: () => ({}),
      structure,
    });
    publisher.targetSiteId.value = "site-1";
    expect(publisher.review.value.plan).toBeNull();
    expect(publisher.review.value.bakedDims).toBeNull();
    expect(structure).not.toHaveBeenCalled();
  });
});
