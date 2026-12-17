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
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          single: () => ({ overrideTypes: async () => ({ data: env.rows.shift(), error: null }) }),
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
vi.mock("@tanstack/vue-query", () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: env.confirm }) }));
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ error: env.error, info: env.info, fromError: (e: Error) => e.message }),
}));
vi.mock("@/composables/useImageUpload", () => ({
  useImageUpload: () => ({ upload: async () => "new-url", uploadError: { value: null } }),
}));
vi.mock("@/composables/locations/useLocations", () => ({ LOCATIONS_QUERY_KEY: "locations" }));
vi.mock("@/lib/storage", () => ({ releaseStoredUrl: env.release }));
vi.mock("@/lib/mapImport/localMedia", () => ({ deleteLocalMap: vi.fn() }));
vi.mock("@/lib/observability/sentry", () => ({ reportHandledError: vi.fn() }));

const recipe = startingRecipe({ id: "p", locationType: "town", settlementAncestorType: null, climate: null, terrain: null });
const view = { cx: 0, cy: 0, width: 1000 };

const row = (updated_at: string, over: Record<string, unknown> = {}) => ({
  id: "p",
  updated_at,
  map_url: null,
  map_pins: [],
  map_scale: null,
  map_recipe: null,
  ...over,
});

function request(over: Partial<KeepRequest> = {}): KeepRequest {
  return {
    place: { id: "p", name: "Ashby", map_url: null, map_recipe: null },
    opened: null,
    oldView: null,
    unit: "mi",
    draw: async () => ({ png: new Blob(["x"]), view, recipe }),
    ...over,
  };
}

beforeEach(() => {
  env.rows = [];
  env.updates = [];
  env.writes = [];
  env.confirm.mockReset().mockResolvedValue(true);
  env.release.mockClear();
  env.error.mockClear();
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

  it("refuses and releases when someone else kept a map underneath, rather than painting over it", async () => {
    env.rows = [row("t1"), row("t2", { map_recipe: { ...recipe, hand: "monk" } })];
    env.updates = [{ data: [], error: null }];
    expect(await useKeepMap().keep(request())).toBe(false);
    expect(env.writes).toHaveLength(1);
    expect(env.error).toHaveBeenCalledWith("Someone else kept a different map for this place.");
    expect(env.release).toHaveBeenCalledWith("new-url");
  });

  it("asks before painting over a picture it did not draw, and draws nothing when refused", async () => {
    env.confirm.mockResolvedValue(false);
    const draw = vi.fn();
    const place = { id: "p", name: "Ashby", map_url: "old", map_recipe: null };
    expect(await useKeepMap().keep(request({ place, draw }))).toBe(false);
    expect(env.confirm).toHaveBeenCalledTimes(1);
    expect(draw).not.toHaveBeenCalled();
  });

  it("does not ask when the picture there was drawn from the place's recipe", async () => {
    const place = { id: "p", name: "Ashby", map_url: "old", map_recipe: { ...recipe } as Record<string, unknown> };
    env.rows = [row("t1", { map_url: "old", map_recipe: recipe })];
    env.updates = [{ data: [{ id: "p" }], error: null }];
    expect(await useKeepMap().keep(request({ place, opened: recipe, oldView: view }))).toBe(true);
    expect(env.confirm).not.toHaveBeenCalled();
  });

  it("asks about a picture added while the screen was open", async () => {
    env.confirm.mockResolvedValue(false);
    env.rows = [row("t1", { map_url: "someone's" })];
    expect(await useKeepMap().keep(request())).toBe(false);
    expect(env.writes).toHaveLength(0);
    expect(env.release).toHaveBeenCalledWith("new-url");
  });
});
