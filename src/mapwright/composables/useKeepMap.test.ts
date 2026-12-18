import { beforeEach, describe, expect, it, vi } from "vitest";
import { useKeepMap, type KeepRequest } from "@/mapwright/composables/useKeepMap";
import { startingRecipe } from "@/mapwright/lib/place/startingRecipe";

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
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        in: async (_column: string, ids: string[]) => ({
          data: env.audienceError ? null : env.audiences.filter((a) => ids.includes(a.id)),
          error: env.audienceError,
        }),
        eq: () => ({
          single: () => ({ overrideTypes: async () => ({ data: env.rows.shift(), error: env.readError }) }),
        }),
      }),
      update: (values: Record<string, unknown>) => {
        const write = { values, filters: [] as [string, unknown][] };
        env.writes.push(write);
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
vi.mock("@/composables/locations/useLocations", () => ({ LOCATIONS_QUERY_KEY: "locations" }));
vi.mock("@/lib/storage", () => ({ releaseStoredUrl: env.release }));
vi.mock("@/lib/mapImport/localMedia", () => ({ deleteLocalMap: vi.fn() }));
vi.mock("@/lib/observability/sentry", () => ({ reportHandledError: vi.fn() }));

const recipe = startingRecipe({ id: "p", locationType: "town", settlementAncestorType: null, climate: null, terrain: null });
const view = { cx: 0, cy: 0, width: 1000 };

const place = (over: Record<string, unknown> = {}) => ({
  id: "p",
  name: "Ashby",
  location_type: "town" as const,
  is_battle_map: false,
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
});
