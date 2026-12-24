import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { defineComponent, h } from "vue";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));

import type { SiteCut } from "../lib/siteCut.types";
import { useSiteCutMaps } from "./useSiteCutMaps";

const CUT: SiteCut = { size: 12, surfaces: [], buildings: [], lines: [], trees: [], props: [], labels: [], names: [] };
const INPUT = { id: "m1", name: "Market corner", campaignId: "c1", cut: CUT, buildingIds: [] as string[] };

function setup() {
  let api!: ReturnType<typeof useSiteCutMaps>;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mount(defineComponent({ setup: () => ((api = useSiteCutMaps()), () => h("div")) }), {
    global: { plugins: [[VueQueryPlugin, { queryClient: client }]] },
  });
  return api;
}

const packs = (ids: string[]) => ids.map((id) => ({ id, pack_id: id, pack_version: 4, status: "published" }));

vi.stubGlobal(
  "OffscreenCanvas",
  class {
    getContext() {
      return { font: "", measureText: () => ({ width: 0 }) };
    }
  },
);

beforeEach(() => {
  fake.reset();
  fake.seed("library_tile_packs", packs(["forest", "sandy-ruins", "water", "wood-interior", "stone-dungeon"]));
});

describe("useSiteCutMaps", () => {
  it("writes the campaign's map with the ground's tile set", async () => {
    await setup().create(INPUT);
    expect(fake.rows("dungeon_maps")).toEqual([
      expect.objectContaining({ id: "m1", user_id: "u1", campaign_id: "c1", default_pack_id: "forest" }),
    ]);
  });

  it("answers the ground of the picked building", async () => {
    const cut: SiteCut = {
      ...CUT,
      buildings: [{ id: "h", name: "House", material: "timber", rings: [[[2, 2], [6, 2], [6, 6], [2, 6]]], door: null }],
    };
    const shapes = await setup().create({ ...INPUT, cut, buildingIds: ["h"] });
    expect(shapes.get("h")?.cells).toHaveLength(16);
  });

  it("makes no second map when the same cut is created again", async () => {
    const api = setup();
    await api.create(INPUT);
    await api.create({ ...INPUT, name: "Renamed" });
    expect(fake.rows("dungeon_maps").map((row) => row.name)).toEqual(["Renamed"]);
  });

  it("removes the map it made and no other", async () => {
    const api = setup();
    await api.create(INPUT);
    await api.create({ ...INPUT, id: "m2" });
    await api.remove("m1");
    expect(fake.rows("dungeon_maps").map((row) => row.id)).toEqual(["m2"]);
  });

  it("writes nothing when a tile set is not published", async () => {
    fake.reset();
    fake.seed("library_tile_packs", packs(["forest"]));
    await expect(setup().create(INPUT)).rejects.toThrow(/tile set/);
    expect(fake.rows("dungeon_maps")).toEqual([]);
  });
});
