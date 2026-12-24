import { beforeEach, describe, expect, it, vi } from "vitest";
import { useKeepMap, type KeepRequest } from "@/mapwright/composables/useKeepMap";
import { startingLandRecipe } from "@/mapwright/lib/place/startingLandRecipe";
import { startingRecipe } from "@/mapwright/lib/place/startingRecipe";
import { planKey } from "@/mapwright/public/painting";
import type { MapRecipe } from "@/mapwright/public/placeRecipe";

const env = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  updates: [] as { data: unknown[] | null; error: Error | null }[],
  writes: [] as { values: Record<string, unknown>; filters: [string, unknown][] }[],
  confirm: vi.fn(),
  release: vi.fn(async () => "released"),
  error: vi.fn(),
  info: vi.fn(),
  upload: vi.fn(async (): Promise<string | null> => "new-url"),
  invalidate: vi.fn(),
  readError: null as Error | null,
  audiences: [] as { id: string; audience: string }[],
  audienceError: null as Error | null,
  asked: [] as string[][],
  /** What happened on the server, in order. */
  log: [] as string[],
  create: vi.fn(),
  remove: vi.fn(),
  report: vi.fn(),
  createMap: vi.fn(),
  removeMap: vi.fn(),
  regions: vi.fn(),
  deleteLocal: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        in: async (_column: string, ids: string[]) => {
          env.asked.push(ids);
          return {
            data: env.audienceError ? null : env.audiences.filter((a) => ids.includes(a.id)),
            error: env.audienceError,
          };
        },
        eq: () => ({
          single: () => ({ overrideTypes: async () => ({ data: env.rows.shift(), error: env.readError }) }),
        }),
      }),
      update: (values: Record<string, unknown>) => {
        const write = { values, filters: [] as [string, unknown][] };
        env.writes.push(write);
        env.log.push("write");
        const chain = {
          eq: (column: string, value: unknown) => (write.filters.push([column, value]), chain),
          select: async () => env.updates.shift(),
        };
        return chain;
      },
    }),
  },
}));
vi.mock("@tanstack/vue-query", () => ({ useQueryClient: () => ({ invalidateQueries: env.invalidate }) }));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: env.confirm }) }));
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ error: env.error, info: env.info, fromError: (e: Error) => e.message }),
}));
vi.mock("@/composables/useImageUpload", () => ({
  useImageUpload: () => ({ upload: env.upload, uploadError: { value: null } }),
}));
vi.mock("@/composables/locations/useLocations", () => ({
  LOCATIONS_QUERY_KEY: "locations",
  useCreateLocation: () => ({ mutateAsync: env.create }),
  useDeleteLocation: () => ({ mutateAsync: env.remove }),
}));
vi.mock("@/composables/locations/useLocationMapRegions", () => ({ upsertLocationMapRegions: env.regions }));
vi.mock("@/cartographer/public/composables/useSiteCutMaps", () => ({
  useSiteCutMaps: () => ({ create: env.createMap, remove: env.removeMap }),
}));
vi.mock("@/lib/storage", () => ({ releaseStoredUrl: env.release }));
vi.mock("@/lib/mapImport/localMedia", () => ({ deleteLocalMap: env.deleteLocal }));
vi.mock("@/lib/observability/sentry", () => ({ reportHandledError: env.report }));

const recipe = startingRecipe({ id: "p", locationType: "town", settlementAncestorType: null, climate: null, terrain: null });
const view = { cx: 0, cy: 0, width: 1000 };

const place = (over: Record<string, unknown> = {}) => ({
  id: "p",
  name: "Ashby",
  location_type: "town" as const,
  is_battle_map: false,
  campaign_id: "c",
  map_url: null,
  map_pins: [],
  map_scale: null,
  map_recipe: null,
  map_motion: null,
  grid_calibration: null,
  map_layer_url: null,
  map_layer_stand_url: null,
  source_map_id: null,
  plan_size: null,
  ...over,
});

const row = (updated_at: string, over: Record<string, unknown> = {}) => ({ ...place(over), updated_at });

function request(over: Partial<KeepRequest> = {}): KeepRequest {
  return { place: place(), oldView: null, unit: "mi", draw: async () => ({ png: new Blob(["x"]), view, recipe }), ...over };
}

beforeEach(() => {
  env.rows = [];
  env.updates = [];
  env.writes = [];
  env.confirm.mockReset().mockResolvedValue(true);
  env.release.mockClear();
  env.error.mockClear();
  env.info.mockClear();
  env.invalidate.mockClear();
  env.upload.mockReset().mockResolvedValue("new-url");
  env.readError = null;
  env.audiences = [];
  env.audienceError = null;
  env.asked = [];
  env.log = [];
  env.create.mockReset().mockImplementation(async (row: { id: string }) => void env.log.push(`create ${row.id}`));
  env.remove.mockReset().mockImplementation(async (id: string) => void env.log.push(`delete ${id}`));
  env.report.mockClear();
  env.deleteLocal.mockClear();
  env.createMap.mockReset().mockImplementation(async (map: { id: string }) => void env.log.push(`map ${map.id}`));
  env.removeMap.mockReset().mockImplementation(async (id: string) => void env.log.push(`unmap ${id}`));
  env.regions.mockReset().mockImplementation(async (rows: { id: string }[]) => {
    for (const r of rows) env.log.push(`region ${r.id}`);
  });
});

describe("useKeepMap", () => {
  it("writes only over the row it just read, and keeps the upload", async () => {
    env.rows = [row("t1")];
    env.updates = [{ data: [{ id: "p" }], error: null }];
    expect(await useKeepMap().keep(request())).toBe(true);
    expect(env.writes[0].filters).toEqual([["id", "p"], ["updated_at", "t1"]]);
    expect(env.release).not.toHaveBeenCalled();
  });

  it("releases the upload when the write fails, so no orphan is left", async () => {
    env.rows = [row("t1")];
    env.updates = [{ data: null, error: new Error("denied") }];
    expect(await useKeepMap().keep(request())).toBe(false);
    expect(env.release).toHaveBeenCalledWith("new-url");
    expect(env.error).toHaveBeenCalledWith("denied");
  });

  it("retries once when the row moved but its recipe did not, so an unrelated edit does not lose the map", async () => {
    env.rows = [row("t1"), row("t2")];
    env.updates = [{ data: [], error: null }, { data: [{ id: "p" }], error: null }];
    expect(await useKeepMap().keep(request())).toBe(true);
    expect(env.writes[1].filters).toContainEqual(["updated_at", "t2"]);
  });

  it.each([
    ["picture", { map_url: "theirs" }, "This place's picture was changed elsewhere."],
    ["recipe", { map_recipe: recipe }, "Someone else kept a different map for this place."],
    ["pins", { map_pins: [{ location_id: "q", x: 0.5, y: 0.5 }] }, "This place was changed elsewhere."],
    ["scale", { map_scale: { unit: "km" } }, "This place was changed elsewhere."],
    ["battle-map flag", { is_battle_map: true }, "This place was changed elsewhere."],
    ["Drawing", { map_layer_url: "d" }, "This place was changed elsewhere."],
    ["type", { location_type: "region" }, "This place was changed elsewhere."],
  ])("writes nothing when the %s changed elsewhere, though the row was not touched since it was read", async (_what, over, message) => {
    env.rows = [row("t1", over)];
    const keeper = useKeepMap();
    expect(await keeper.keep(request())).toBe(false);
    expect(env.writes).toHaveLength(0);
    expect(keeper.changed.value).toBe(message);
    expect(env.release).toHaveBeenCalledWith("new-url");
  });

  it("asks before painting over a picture it did not draw, and draws nothing when refused", async () => {
    env.confirm.mockResolvedValue(false);
    const draw = vi.fn();
    expect(await useKeepMap().keep(request({ place: place({ map_url: "old" }), draw }))).toBe(false);
    expect(env.confirm).toHaveBeenCalledTimes(1);
    expect(draw).not.toHaveBeenCalled();
  });

  it("does not ask when the picture there was drawn from the place's recipe", async () => {
    const kept = place({ map_url: "old", map_recipe: { ...recipe } });
    env.rows = [row("t1", { map_url: "old", map_recipe: recipe })];
    env.updates = [{ data: [{ id: "p" }], error: null }];
    expect(await useKeepMap().keep(request({ place: kept, oldView: view }))).toBe(true);
    expect(env.confirm).not.toHaveBeenCalled();
    expect(env.invalidate).toHaveBeenCalledWith({ queryKey: ["locations"] });
  });

  it("says how many pins it moved to the edge", async () => {
    const pins = [{ location_id: "q", x: 0.99, y: 0.5 }];
    env.rows = [row("t1", { map_pins: pins })];
    env.updates = [{ data: [{ id: "p" }], error: null }];
    await useKeepMap().keep(request({ place: place({ map_pins: pins }), oldView: { cx: 0, cy: 0, width: 4000 } }));
    expect(env.info).toHaveBeenCalledWith("1 pin was moved to the edge of the new map.");
  });

  it("writes the places put on the map, and leaves off the ones taken off", async () => {
    // Bug: the screen's places never handed to the write.
    env.rows = [row("t1", { map_pins: [{ child_location_id: "mill", x: 0.5, y: 0.5 }] })];
    env.updates = [{ data: [{ id: "p" }], error: null }];
    const placed = { ...recipe, town: { ...recipe.town, pins: [{ id: "p", kind: "place" as const, x: 0, y: 0, locationId: "inn" }] } };
    await useKeepMap().keep(
      request({
        place: place({ map_pins: [{ child_location_id: "mill", x: 0.5, y: 0.5 }] }),
        places: [{ id: "inn", name: "The Gull", location_type: "inn", image_url: null }],
        removed: new Set(["mill"]),
        draw: async () => ({ png: new Blob(["x"]), view, recipe: placed }),
      }),
    );
    expect((env.writes[0].values.map_pins as { child_location_id: string }[]).map((p) => p.child_location_id)).toEqual(["inn"]);
  });

  const placing = (...ids: string[]) =>
    request({
      places: ids.map((id) => ({ id, name: id, location_type: "inn" as const, image_url: null })),
      draw: async () => ({
        png: new Blob(["x"]),
        view,
        recipe: {
          ...recipe,
          town: { ...recipe.town, pins: ids.map((id) => ({ id: `p-${id}`, kind: "place" as const, x: 0, y: 0, locationId: id })) },
        },
      }),
    });

  it("shows players a new pin only where the whole party may see the place", async () => {
    // Bug: an unrevealed place, or one shown to some characters only, named to every player.
    env.rows = [row("t1")];
    env.updates = [{ data: [{ id: "p" }], error: null }];
    env.audiences = [
      { id: "open", audience: "party" },
      { id: "secret", audience: "nobody" },
      { id: "some", audience: "members" },
    ];
    await useKeepMap().keep(placing("open", "secret", "some"));
    const pins = env.writes[0].values.map_pins as { child_location_id: string; visible_to_players: boolean }[];
    expect(pins.map((p) => [p.child_location_id, p.visible_to_players])).toEqual([
      ["open", true],
      ["secret", false],
      ["some", false],
    ]);
  });

  it("writes nothing when who may see a place cannot be read", async () => {
    env.rows = [row("t1")];
    env.audienceError = new Error("offline");
    expect(await useKeepMap().keep(placing("inn"))).toBe(false);
    expect(env.writes).toHaveLength(0);
    expect(env.error).toHaveBeenCalledWith("offline");
  });

  it("says a recipe is too large before uploading anything", async () => {
    // Bug: the upload made, then the column's check refusing the row with a raw database error.
    const huge = { ...recipe, town: { ...recipe.town, names: { a: "x".repeat(1_000_000) } } };
    expect(await useKeepMap().keep(request({ draw: async () => ({ png: new Blob(["x"]), view, recipe: huge }) }))).toBe(false);
    expect(env.upload).not.toHaveBeenCalled();
    expect(env.error).toHaveBeenCalledWith(expect.stringContaining("too much to be saved"));
  });

  it("keeps once for a double click", async () => {
    env.rows = [row("t1")];
    env.updates = [{ data: [{ id: "p" }], error: null }];
    const keeper = useKeepMap();
    expect(await Promise.all([keeper.keep(request()), keeper.keep(request())])).toEqual([true, false]);
    expect(env.upload).toHaveBeenCalledTimes(1);
  });

  it("reports a failed read instead of writing blind", async () => {
    env.readError = new Error("offline");
    expect(await useKeepMap().keep(request())).toBe(false);
    expect(env.error).toHaveBeenCalledWith("offline");
    expect(env.writes).toHaveLength(0);
  });

  it("writes nothing when the upload comes back empty", async () => {
    env.upload.mockResolvedValue(null);
    expect(await useKeepMap().keep(request())).toBe(false);
    expect(env.error).toHaveBeenCalledWith("The map could not be uploaded.");
    expect(env.writes).toHaveLength(0);
  });

  it("does not save a map the DM discards while it uploads, however long the question stays open", async () => {
    let answer!: (yes: boolean) => void;
    let uploaded!: (url: string) => void;
    env.upload.mockReturnValue(new Promise((resolve) => (uploaded = resolve)));
    env.rows = [row("t1")];
    env.updates = [{ data: [{ id: "p" }], error: null }];
    const keeper = useKeepMap();
    const kept = keeper.keep(request());
    const leaving = keeper.discard(() => new Promise((resolve) => (answer = resolve)));
    uploaded("new-url");
    await new Promise((resolve) => setTimeout(resolve));
    expect(env.writes).toHaveLength(0);
    answer(true);
    expect(await leaving).toBe(true);
    expect(await kept).toBe(false);
    expect(env.writes).toHaveLength(0);
    expect(env.release).toHaveBeenCalledWith("new-url");
  });

  it("saves as usual when the DM asked to leave and then stayed", async () => {
    env.rows = [row("t1")];
    env.updates = [{ data: [{ id: "p" }], error: null }];
    const keeper = useKeepMap();
    const kept = keeper.keep(request());
    await keeper.discard(async () => false);
    expect(await kept).toBe(true);
  });

  it("does not offer to discard a write already on its way (bug: 'Discard' answered, map saved anyway)", async () => {
    let landed!: (r: { data: unknown[]; error: null }) => void;
    env.rows = [row("t1")];
    env.updates = [new Promise((resolve) => (landed = resolve)) as never];
    const keeper = useKeepMap();
    const kept = keeper.keep(request());
    await vi.waitFor(() => expect(env.writes).toHaveLength(1));
    const ask = vi.fn(async () => true);
    const leaving = keeper.discard(ask);
    landed({ data: [{ id: "p" }], error: null });
    expect(await leaving).toBe(true);
    expect(await kept).toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });

  const draft = (id: string, kind: "house" | "landmark" = "house") => ({
    id,
    name: `The ${id}`,
    location_type: "tavern" as const,
    era_start: 1200,
    parent_id: "p",
    target: { kind, id: `t-${id}`, landmark: kind === "house" ? null : ("mill" as const), name: null, at: [100, 0] as [number, number], rings: [] },
  });
  const pinnedRecipe = (id: string) => ({
    ...recipe,
    town: { ...recipe.town, pins: [{ id: `p-${id}`, kind: "mill" as const, x: 100, y: 0, locationId: id }] },
  });
  /** A Keep of houses made on the map, each with its pin in the recipe that was drawn. */
  const making = (...ids: string[]) =>
    request({
      made: ids.map((id) => draft(id)),
      draw: async () => ({ png: new Blob(["x"]), view, recipe: { ...recipe, town: { ...recipe.town, pins: ids.flatMap((id) => pinnedRecipe(id).town.pins) } } }),
    });
  const written = () => env.writes[0].values.map_pins as { child_location_id: string; visible_to_players: boolean }[];
  const ok = () => {
    env.rows = [row("t1")];
    env.updates = [{ data: [{ id: "p" }], error: null }];
  };

  it("creates a made place before the map that pins it, under the settlement's campaign", async () => {
    // Bug: the row written first, so its pin names a place that does not exist yet.
    ok();
    expect(await useKeepMap().keep(making("gull"))).toBe(true);
    expect(env.log).toEqual(["create gull", "write"]);
    expect(env.create).toHaveBeenCalledWith({
      id: "gull",
      name: "The gull",
      parent_id: "p",
      location_type: "tavern",
      era_start: 1200,
      campaign_id: "c",
    });
    expect(written()).toEqual([expect.objectContaining({ child_location_id: "gull", visible_to_players: false })]);
  });

  it("keeps a made landmark hidden, without asking whether players may see it", async () => {
    // Bug: a brand-new id looked up and shown to players on the answer.
    ok();
    env.audiences = [{ id: "mill", audience: "party" }];
    await useKeepMap().keep(
      request({ made: [draft("mill", "landmark")], draw: async () => ({ png: new Blob(["x"]), view, recipe: pinnedRecipe("mill") }) }),
    );
    expect(written()).toEqual([expect.objectContaining({ child_location_id: "mill", visible_to_players: false })]);
    expect(env.asked).toEqual([]);
  });

  it("does not create a made landmark the DM took off the map", async () => {
    // Bug: a place created with no pin anywhere.
    ok();
    await useKeepMap().keep(request({ made: [draft("mill", "landmark")] }));
    expect(env.create).not.toHaveBeenCalled();
    expect(written()).toEqual([]);
  });

  it.each([
    ["the place changed elsewhere", () => (env.rows = [row("t1", { map_url: "theirs" }), row("t1")]), 0],
    ["the write failed", () => (env.updates = [{ data: null, error: new Error("denied") }]), 1],
    [
      "the retry found it changed",
      () => {
        env.rows = [row("t1"), row("t2", { map_url: "theirs" })];
        env.updates = [{ data: [], error: null }];
      },
      1,
    ],
  ])("leaves no made place behind when %s", async (_why, arrange, creates) => {
    ok();
    arrange();
    expect(await useKeepMap().keep(making("gull"))).toBe(false);
    expect(env.create).toHaveBeenCalledTimes(creates);
    expect(env.remove.mock.calls).toEqual(creates ? [["gull"]] : []);
  });

  it("deletes what it made when the second insert fails", async () => {
    ok();
    env.create.mockImplementation(async (row: { id: string }) => {
      if (row.id === "b") throw new Error("quota");
    });
    expect(await useKeepMap().keep(making("a", "b"))).toBe(false);
    expect(env.remove.mock.calls).toEqual([["a"], ["b"]]);
    expect(env.writes).toHaveLength(0);
  });

  it("removes the made places when the DM discards while they are being created", async () => {
    let created!: () => void;
    env.create.mockReturnValue(new Promise<void>((resolve) => (created = resolve)));
    ok();
    const keeper = useKeepMap();
    const kept = keeper.keep(making("gull"));
    await vi.waitFor(() => expect(env.create).toHaveBeenCalled());
    await keeper.discard(async () => true);
    created();
    expect(await kept).toBe(false);
    expect(env.writes).toHaveLength(0);
    expect(env.remove).toHaveBeenCalledWith("gull");
  });

  it("does not insert again a place whose delete failed, and reports it", async () => {
    // Bug: the retried Keep refused by the server for a duplicate id.
    // The middle row is the look back after the failed write.
    env.rows = [row("t1"), row("t1"), row("t1")];
    env.updates = [{ data: null, error: new Error("denied") }, { data: [{ id: "p" }], error: null }];
    const failure = new Error("offline");
    env.remove.mockRejectedValueOnce(failure);
    const keeper = useKeepMap();
    expect(await keeper.keep(making("gull"))).toBe(false);
    expect(env.report).toHaveBeenCalledWith(failure, "mapwright:delete-unkept-place");
    env.audiences = [{ id: "gull", audience: "nobody" }];
    expect(await keeper.keep(making("gull"))).toBe(true);
    expect(env.create).toHaveBeenCalledTimes(1);
    expect(env.writes[1].values.map_pins).toEqual([expect.objectContaining({ child_location_id: "gull" })]);
  });

  it("inserts a remembered place again when it is no longer there", async () => {
    // Bug: the DM removed the leftover by hand, and the next map pins a missing row.
    // The middle row is the look back after the failed write.
    env.rows = [row("t1"), row("t1"), row("t1")];
    env.updates = [{ data: null, error: new Error("denied") }, { data: [{ id: "p" }], error: null }];
    env.remove.mockRejectedValueOnce(new Error("offline"));
    const keeper = useKeepMap();
    await keeper.keep(making("gull"));
    await keeper.keep(making("gull"));
    expect(env.create).toHaveBeenCalledTimes(2);
  });

  it("never deletes a place a kept map already pins", async () => {
    // Bug: a later Keep failing takes the earlier map's places with it.
    ok();
    const keeper = useKeepMap();
    await keeper.keep(making("gull"));
    env.rows = [row("t1")];
    env.updates = [{ data: null, error: new Error("denied") }];
    env.audiences = [{ id: "gull", audience: "nobody" }];
    expect(await keeper.keep(making("gull"))).toBe(false);
    expect(env.create).toHaveBeenCalledTimes(1);
    expect(env.remove).not.toHaveBeenCalled();
  });

  it.each([
    ["the reply to a write that landed was lost", () => env.rows.push(row("t2", { map_url: "new-url" }))],
    // Every read from the insert on fails.
    ["the row cannot be read back", () => env.create.mockImplementation(async () => void (env.readError = new Error("offline")))],
  ])("keeps the made places when %s", async (_why, arrange) => {
    // Bug: the map on the server pinning places that were then deleted.
    env.rows = [row("t1")];
    env.updates = [{ data: null, error: new Error("network") }];
    env.upload.mockResolvedValue("new-url");
    arrange();
    expect(await useKeepMap().keep(making("gull"))).toBe(false);
    expect(env.remove).not.toHaveBeenCalled();
  });

  it("creates nothing when the DM discards while the map uploads", async () => {
    let uploaded!: (url: string) => void;
    env.upload.mockReturnValue(new Promise((resolve) => (uploaded = resolve)));
    ok();
    const keeper = useKeepMap();
    const kept = keeper.keep(making("gull"));
    await keeper.discard(async () => true);
    uploaded("new-url");
    expect(await kept).toBe(false);
    expect(env.create).not.toHaveBeenCalled();
  });

  const ground = { size: 24, surfaces: [], buildings: [], lines: [], trees: [], props: [], labels: [], names: [] };
  /** A Keep of one battle map cut at (100, 0), its pin in the recipe that was drawn. */
  const cutting = (over: Partial<KeepRequest> = {}) => {
    const made = {
      ...draft("yard"),
      target: { kind: "cut" as const, id: "m", landmark: null, name: null, at: [100, 0] as [number, number], rings: [] },
      cut: { squares: 24, mapId: "m", rooms: [] as { id: string; regionId: string; buildingId: string; name: string }[] },
    };
    const pins = [{ id: "p-yard", kind: "cut" as const, x: 100, y: 0, locationId: "yard" }];
    return request({
      made: [made],
      cut: vi.fn(async () => ground),
      draw: async () => ({ png: new Blob(["x"]), view, recipe: { ...recipe, town: { ...recipe.town, pins } } }),
      ...over,
    });
  };

  it("cuts the frame, writes its map, then the place that names it, then the town", async () => {
    // Bug: the place made without its battle map, or before the map it points at.
    ok();
    const cut = vi.fn(async () => ground);
    expect(await useKeepMap().keep(cutting({ cut }))).toBe(true);
    expect(cut).toHaveBeenCalledWith({ cx: 100, cy: 0, squares: 24 });
    expect(env.log).toEqual(["map m", "create yard", "write"]);
    expect(env.createMap).toHaveBeenCalledWith({ id: "m", name: "The yard", campaignId: "c", cut: ground, buildingIds: [] });
    expect(env.create).toHaveBeenCalledWith(expect.objectContaining({ id: "yard", source_map_id: "m" }));
    expect(env.removeMap).not.toHaveBeenCalled();
  });

  it("uploads and writes nothing when the ground cannot be cut", async () => {
    // Bug: the cut taken after the upload, or a place kept with no map.
    ok();
    const cut = vi.fn(async () => {
      throw new Error("no ground");
    });
    expect(await useKeepMap().keep(cutting({ cut }))).toBe(false);
    expect(env.upload).not.toHaveBeenCalled();
    expect(env.createMap).not.toHaveBeenCalled();
    expect(env.create).not.toHaveBeenCalled();
    expect(env.writes).toHaveLength(0);
  });

  it("refuses a cut it has no way to take, rather than keep a place with no map", async () => {
    ok();
    expect(await useKeepMap().keep(cutting({ cut: undefined }))).toBe(false);
    expect(env.upload).not.toHaveBeenCalled();
    expect(env.create).not.toHaveBeenCalled();
  });

  it("makes no place when its battle map is refused, and clears up the map that may have landed", async () => {
    ok();
    env.createMap.mockRejectedValue(new Error("quota"));
    expect(await useKeepMap().keep(cutting())).toBe(false);
    expect(env.create).not.toHaveBeenCalled();
    expect(env.removeMap).toHaveBeenCalledWith("m");
    expect(env.writes).toHaveLength(0);
  });

  it("removes the place and then its map when the town cannot be written", async () => {
    ok();
    env.rows = [row("t1"), row("t1")];
    env.updates = [{ data: null, error: new Error("denied") }];
    expect(await useKeepMap().keep(cutting())).toBe(false);
    expect(env.log.slice(-2)).toEqual(["delete yard", "unmap m"]);
  });

  it("keeps the place and its map when the town write may have landed", async () => {
    ok();
    env.rows = [row("t1"), row("t1", { map_url: "new-url" })];
    env.updates = [{ data: null, error: new Error("reply lost") }];
    expect(await useKeepMap().keep(cutting())).toBe(false);
    expect(env.remove).not.toHaveBeenCalled();
    expect(env.removeMap).not.toHaveBeenCalled();
  });

  it("keeps the map of a place that would not delete, and writes it again on the next Keep", async () => {
    // Bug: a place left standing without its battle map, or a second place under one id.
    env.rows = [row("t1"), row("t1"), row("t1")];
    env.updates = [{ data: null, error: new Error("denied") }, { data: [{ id: "p" }], error: null }];
    env.remove.mockRejectedValueOnce(new Error("offline"));
    env.audiences = [{ id: "yard", audience: "nobody" }];
    const keeper = useKeepMap();
    await keeper.keep(cutting());
    expect(env.removeMap).not.toHaveBeenCalled();
    expect(await keeper.keep(cutting())).toBe(true);
    expect(env.createMap).toHaveBeenCalledTimes(2);
    expect(env.create).toHaveBeenCalledTimes(1);
  });

  it("reports a battle map that would not delete", async () => {
    ok();
    env.rows = [row("t1"), row("t1")];
    env.updates = [{ data: null, error: new Error("denied") }];
    const stuck = new Error("offline");
    env.removeMap.mockRejectedValue(stuck);
    expect(await useKeepMap().keep(cutting())).toBe(false);
    expect(env.report).toHaveBeenCalledWith(stuck, "mapwright:delete-unkept-battle-map");
  });

  const rooms = ["smithy", "barn"].map((id) => ({ id, regionId: `r-${id}`, buildingId: `b-${id}`, name: `The ${id}` }));
  const shape = { cells: ["1,1" as const], vertices: null, signature: "sig" };
  const built = {
    ...ground,
    buildings: rooms.map((room) => ({ id: room.buildingId, name: "House", material: "timber" as const, rings: [], door: null })),
  };
  /** A Keep of a battle map with two of its buildings picked as rooms. */
  const roomed = () => {
    env.createMap.mockImplementation(async (map: { id: string }) => {
      env.log.push(`map ${map.id}`);
      return new Map(rooms.map((room) => [room.buildingId, shape]));
    });
    const base = cutting({ cut: vi.fn(async () => built) });
    return { ...base, made: [{ ...base.made![0], cut: { squares: 24, mapId: "m", rooms } }] };
  };
  const createdIds = () => env.create.mock.calls.map(([made]) => (made as { id: string }).id);
  const seen = (...ids: string[]) => ids.map((id) => ({ id, audience: "nobody" }));

  it("makes each picked building a hidden room of the cut place, bound to its ground", async () => {
    // Bug: rooms under the town, before the place they are in, shown to players, or left unbound.
    ok();
    expect(await useKeepMap().keep(roomed())).toBe(true);
    expect(env.log).toEqual(["map m", "create yard", "create smithy", "create barn", "region r-smithy", "region r-barn", "write"]);
    expect(env.createMap).toHaveBeenCalledWith(expect.objectContaining({ buildingIds: ["b-smithy", "b-barn"] }));
    expect(env.create).toHaveBeenCalledWith({ id: "smithy", name: "The smithy", parent_id: "yard", location_type: "room", campaign_id: "c" });
    expect(env.regions.mock.calls[0][0][0]).toEqual({
      id: "r-smithy",
      site_location_id: "yard",
      space_location_id: "smithy",
      region_role: "space",
      derived_from: "dm",
      label: null,
      cells: ["1,1"],
      vertices: null,
      cell_signature: "sig",
    });
  });

  it("writes nothing when a picked building is not on the ground that was cut", async () => {
    ok();
    expect(await useKeepMap().keep({ ...roomed(), cut: async () => ({ ...built, buildings: built.buildings.slice(1) }) })).toBe(false);
    expect(env.upload).not.toHaveBeenCalled();
    expect(env.create).not.toHaveBeenCalled();
    expect(env.error).toHaveBeenCalledWith(expect.stringContaining("The smithy no longer stands"));
  });

  it.each([
    ["a room is refused", () => env.create.mockImplementation(async (made: { id: string }) => {
      env.log.push(`create ${made.id}`);
      if (made.id === "barn") throw new Error("quota");
    })],
    ["the rooms' outlines are refused", () => env.regions.mockRejectedValue(new Error("denied"))],
    ["the town cannot be written", () => (env.updates = [{ data: null, error: new Error("denied") }])],
  ])("removes the rooms, then their place, then its map when %s", async (_why, arrange) => {
    ok();
    env.rows = [row("t1"), row("t1")];
    arrange();
    expect(await useKeepMap().keep(roomed())).toBe(false);
    expect(env.log.slice(-4)).toEqual(["delete smithy", "delete barn", "delete yard", "unmap m"]);
  });

  it("keeps the place and map of a room that will not delete, and finishes them on the next Keep", async () => {
    // Bug: the parent deleted from under a room, or the retry inserting the stuck room again.
    env.rows = [row("t1"), row("t1")];
    env.updates = [{ data: null, error: new Error("denied") }];
    env.remove.mockRejectedValueOnce(new Error("offline"));
    const keeper = useKeepMap();
    expect(await keeper.keep(roomed())).toBe(false);
    expect(env.remove.mock.calls).toEqual([["smithy"], ["barn"]]);
    expect(env.removeMap).not.toHaveBeenCalled();
    ok();
    env.audiences = seen("yard", "smithy");
    env.create.mockClear();
    env.regions.mockClear();
    expect(await keeper.keep(roomed())).toBe(true);
    expect(createdIds()).toEqual(["barn"]);
    expect(env.regions.mock.calls[0][0].map((r: { id: string }) => r.id)).toEqual(["r-smithy", "r-barn"]);
  });

  it("finishes a half-written place though nobody could say whether the map was written", async () => {
    // Bug: the place taken for kept while offline, and passed over by every later Keep with rooms missing.
    ok();
    env.regions.mockImplementationOnce(async () => {
      env.readError = new Error("offline");
      throw new Error("offline");
    });
    const keeper = useKeepMap();
    expect(await keeper.keep(roomed())).toBe(false);
    expect(env.remove).not.toHaveBeenCalled();
    env.readError = null;
    ok();
    env.audiences = seen("yard", "smithy", "barn");
    env.create.mockClear();
    expect(await keeper.keep(roomed())).toBe(true);
    expect(env.regions).toHaveBeenCalledTimes(2);
    expect(createdIds()).toEqual([]);
  });

  it("leaves the rooms of a kept place alone on a later Keep", async () => {
    // Bug: a room the DM has since redrawn written back to the cut's outline.
    ok();
    const keeper = useKeepMap();
    await keeper.keep(roomed());
    ok();
    env.audiences = seen("yard", "smithy", "barn");
    expect(await keeper.keep(roomed())).toBe(true);
    expect(env.create).toHaveBeenCalledTimes(3);
    expect(env.regions).toHaveBeenCalledTimes(1);
    expect(env.createMap).toHaveBeenCalledTimes(1);
  });
});

describe("keeping over the other maker's map", () => {
  const land = startingLandRecipe({ id: "p", locationType: "region", climate: null });
  const drawLand = async () => ({ png: new Blob(["x"]), view, recipe: land });
  const overTown = (over: Partial<KeepRequest> = {}) =>
    request({ place: place({ map_url: "old", map_recipe: recipe, location_type: "region" }), draw: drawLand, ...over });

  it("asks first, naming both, and writes nothing when refused (bug: a town's settings lost unasked)", async () => {
    env.confirm.mockResolvedValue(false);
    expect(await useKeepMap().keep(overTown())).toBe(false);
    expect(env.confirm).toHaveBeenCalledWith(
      "Replace the town map kept on Ashby with this land map? Its settings are lost.",
      { confirmLabel: "Replace", danger: true },
    );
    expect(env.upload).not.toHaveBeenCalled();
    expect(env.writes).toHaveLength(0);
  });

  it("carries no pin through a view in the other map's coordinates (bug: pins thrown across the sheet)", async () => {
    const pins = [{ child_location_id: "q", x: 0.99, y: 0.5 }];
    env.rows = [row("t1", { map_url: "old", map_recipe: recipe, location_type: "region", map_pins: pins })];
    env.updates = [{ data: [{ id: "p" }], error: null }];
    const kept = place({ map_url: "old", map_recipe: recipe, location_type: "region", map_pins: pins });
    expect(await useKeepMap().keep(overTown({ place: kept, oldView: { cx: 0, cy: 0, width: 4000 } }))).toBe(true);
    expect(env.writes[0].values.map_pins).toEqual(pins);
  });

  it("sees a land changed elsewhere (bug: another DM's land written over, both read as no recipe)", async () => {
    const opened = place({ map_recipe: land, location_type: "region" });
    env.rows = [row("t1", { map_recipe: { ...land, paint: "flat" }, location_type: "region" })];
    const keeper = useKeepMap();
    expect(await keeper.keep(request({ place: opened, draw: drawLand }))).toBe(false);
    expect(keeper.changed.value).toBe("Someone else kept a different map for this place.");
    expect(env.confirm).not.toHaveBeenCalled();
  });
});

describe("useKeepMap on a painted place", () => {
  const lettered = { units: "feet" as const, title: "Ashby" };
  const painted = { plan: planKey(recipe, lettered), look: "painted" };
  const linked = { id: "a", kind: "place" as const, x: 0, y: 0, locationId: "inn" };
  const stored = { ...recipe, keptView: view, painted, printed: ["Old Name"], keptAs: "paint.webp" };
  const onPlace = { map_url: "u/paint.webp", map_recipe: stored };
  const redrawn = { ...recipe, decline: "ruined" as const };

  function keepRequest(drawnRecipe: MapRecipe, over: Partial<KeepRequest> = {}, drawnView = view): KeepRequest {
    return request({
      place: place(onPlace),
      oldView: view,
      // As `useInkPreview.png` answers: the recipe as opened, `painted` and all, with the drawing's own names.
      draw: async () => ({ png: new Blob(["x"]), view: drawnView, recipe: { ...stored, printed: ["Old Name"], ...drawnRecipe } }),
      ...over,
    });
  }

  beforeEach(() => {
    env.rows = [row("t1", onPlace)];
    env.updates = [{ data: [{ id: "p" }], error: null }];
  });

  const written = () => env.writes[0].values as { map_url: string; map_recipe: Record<string, unknown> };

  function expectPaintingKept() {
    expect(env.upload).not.toHaveBeenCalled();
    expect(written().map_url).toBe("u/paint.webp");
    expect(written().map_recipe).toMatchObject({ painted, printed: ["Old Name"], keptAs: "paint.webp" });
    // Bug: the grid or moving picture laid over the painting since, or this device's copy, dropped with no new picture.
    expect(env.writes[0].values).not.toHaveProperty("grid_calibration");
    expect(env.writes[0].values).not.toHaveProperty("map_motion");
    expect(env.deleteLocal).not.toHaveBeenCalled();
  }

  it("keeps the painting without asking when the drawn sheet and its frame are the same", async () => {
    // Bug: every Keep uploading the drawn map over a paid painting.
    const ask = vi.fn();
    expect(await useKeepMap().keep(keepRequest(recipe, { painted: ask }))).toBe(true);
    expect(ask).not.toHaveBeenCalled();
    expectPaintingKept();
  });

  it("does not ask when only a pin's linked place or a year looked at differs", async () => {
    // Bug: the key counting what the painting does not show.
    const was = { ...recipe, town: { ...recipe.town, pins: [linked] } };
    const onLinked = { ...onPlace, map_recipe: { ...stored, ...was, painted: { ...painted, plan: planKey(was, { units: "feet", title: "Ashby" }) } } };
    env.rows = [row("t1", onLinked)];
    const now = { ...was, founded: 900, town: { ...was.town, pins: [{ ...linked, locationId: "mill" }] } };
    const ask = vi.fn();
    expect(await useKeepMap().keep(keepRequest(now, { place: place(onLinked), painted: ask }))).toBe(true);
    expect(ask).not.toHaveBeenCalled();
    expect(env.upload).not.toHaveBeenCalled();
  });

  it.each([
    ["the units changed", { unit: "km" as const }, recipe],
    ["another name would be lettered", {}, { ...recipe, printed: ["Old Name", "The Mill"] }],
  ])("asks when %s (bug: a wrong scale bar or name kept without a word)", async (_what, over, drawn) => {
    const ask = vi.fn(async () => "painting" as const);
    await useKeepMap().keep(keepRequest(drawn, { ...over, painted: ask }));
    expect(ask).toHaveBeenCalledWith("changed");
  });

  it("keeps a painting that does without its small names, though the drawing letters them", async () => {
    // Bug: every Keep of such a painting asking what to do with it, and "Drawn" picked losing paid work.
    const without = { ...stored, painted: { ...painted, left: ["Mill Lane"] } };
    env.rows = [row("t1", { ...onPlace, map_recipe: without })];
    const ask = vi.fn(async () => null);
    const drawn = { ...recipe, painted: without.painted, printed: ["Mill Lane", "Old Name"] };
    expect(await useKeepMap().keep(keepRequest(drawn, { place: place({ ...onPlace, map_recipe: without }), painted: ask }))).toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });

  it("asks about a changed sheet, and keeps the painting when told to", async () => {
    const ask = vi.fn(async () => "painting" as const);
    expect(await useKeepMap().keep(keepRequest(redrawn, { painted: ask }))).toBe(true);
    expect(ask).toHaveBeenCalledWith("changed");
    expectPaintingKept();
    expect(written().map_recipe.decline).toBe("ruined");
  });

  it("drops `painted` with the painting when the drawn map is chosen", async () => {
    // Bug: the screen's recipe, `painted` and all, written over a drawn picture.
    expect(await useKeepMap().keep(keepRequest({ ...redrawn, printed: ["New Name"] }, { painted: async () => "drawn" }))).toBe(true);
    expect(written().map_url).toBe("new-url");
    expect(written().map_recipe).not.toHaveProperty("painted");
    expect(written().map_recipe.printed).toEqual(["New Name"]);
    expect(env.writes[0].values).toMatchObject({ grid_calibration: null, map_motion: null });
    expect(env.deleteLocal).toHaveBeenCalledWith("p");
  });

  const elsewhere = { ...view, cx: 5 };

  it.each([
    ["moved", recipe],
    ["moved", redrawn],
  ])("asks about a %s frame, whatever the plan says", async (why, drawnRecipe) => {
    const ask = vi.fn(async () => "drawn" as const);
    await useKeepMap().keep(keepRequest(drawnRecipe, { painted: ask }, elsewhere));
    expect(ask).toHaveBeenCalledWith(why);
    expect(written().map_recipe).not.toHaveProperty("painted");
  });

  it("never leaves the painting under a moved frame, even if answered so", async () => {
    // Bug: pins carried to a view the painting does not show.
    expect(await useKeepMap().keep(keepRequest(recipe, { painted: async () => "painting" }, elsewhere))).toBe(false);
    expect(env.writes).toHaveLength(0);
    expect(env.upload).not.toHaveBeenCalled();
  });

  it.each([
    ["cancelled", { painted: async () => null }],
    ["not offered a question", {}],
  ])("writes nothing when the choice is %s", async (_how, over) => {
    const keeper = useKeepMap();
    expect(await keeper.keep(keepRequest(redrawn, over))).toBe(false);
    expect(env.writes).toHaveLength(0);
    expect(env.upload).not.toHaveBeenCalled();
    expect(env.error).not.toHaveBeenCalled();
  });

  it("does not release the painting when the write that kept it fails", async () => {
    // Bug: the `finally` treating the painting's address as this Keep's own unkept upload.
    env.updates = [{ data: null, error: new Error("denied") }];
    expect(await useKeepMap().keep(keepRequest(recipe))).toBe(false);
    expect(env.writes).toHaveLength(1);
    expect(env.release).not.toHaveBeenCalled();
  });

  it("writes nothing over a painting made elsewhere since the screen opened", async () => {
    env.rows = [row("t1", { ...onPlace, map_recipe: { ...stored, painted: { ...painted, look: "chart" } } })];
    const keeper = useKeepMap();
    expect(await keeper.keep(keepRequest(recipe))).toBe(false);
    expect(env.writes).toHaveLength(0);
    expect(keeper.changed.value).toBe("Someone else kept a different map for this place.");
  });

  const inn = { id: "mill", name: "The Mill", parent_id: "p", location_type: "tavern" as const, era_start: null, target: { kind: "landmark" as const, id: "t", landmark: "mill" as const, name: null, at: [0, 0] as [number, number], rings: [] } };
  const withMill = { ...recipe, town: { ...recipe.town, pins: [{ id: "b", kind: "place" as const, x: 0, y: 0, locationId: "mill" }] } };

  it.each([
    ["did not land", false],
    ["landed though the reply was lost", true],
  ])("judges a made place by the recipe, not the unchanged address, when the write %s", async (_how, lands) => {
    // Bug: `map_url` is the same before and after, so a failed write read as kept and left the place behind.
    env.updates = [{ data: null, error: new Error("denied") }];
    let reads = 0;
    env.rows = [row("t1", onPlace)];
    const shift = env.rows.shift.bind(env.rows);
    env.rows.shift = () => {
      if (reads++ === 0) return shift();
      // The row as the database hands it back: what was written, keys in another order, or what was there.
      const sent = written().map_recipe;
      return row("t2", { ...onPlace, map_recipe: lands ? Object.fromEntries(Object.entries(sent).reverse()) : stored });
    };
    const ask = async () => "painting" as const;
    expect(await useKeepMap().keep(keepRequest(withMill, { made: [inn], painted: ask }))).toBe(false);
    expect(env.log.includes("delete mill")).toBe(!lands);
  });

  it("says the painting goes when the other maker's map replaces it, and writes no `painted`", async () => {
    const land = startingLandRecipe({ id: "p", locationType: "region", climate: null });
    expect(await useKeepMap().keep(request({ place: place(onPlace), draw: async () => ({ png: new Blob(["x"]), view, recipe: land }) }))).toBe(true);
    expect(env.confirm).toHaveBeenCalledWith(expect.stringContaining("The painting goes"), expect.anything());
    expect(written().map_recipe).not.toHaveProperty("painted");
  });

  it("writes no `painted` onto a place that has no picture left to be painted", async () => {
    env.rows = [row("t1", { map_recipe: stored })];
    expect(await useKeepMap().keep(keepRequest(recipe, { place: place({ map_recipe: stored }) }))).toBe(true);
    expect(written().map_recipe).not.toHaveProperty("painted");
    expect(written().map_url).toBe("new-url");
  });
});
