import { beforeEach, describe, expect, it, vi } from "vitest";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));

import { reconcileSiteDoorEndpoints, upsertLocationMapRegions } from "./useLocationMapRegions";

const row = { id: "r1", site_location_id: "yard", space_location_id: "smithy", cells: ["1,1" as const] };

beforeEach(() => fake.reset());

describe("upsertLocationMapRegions", () => {
  it("rewrites the region written before under the same id, so a Keep tried again adds none", async () => {
    await upsertLocationMapRegions([row]);
    await upsertLocationMapRegions([{ ...row, cells: ["2,2"] }]);
    expect(fake.rows("location_map_regions")).toEqual([expect.objectContaining({ id: "r1", user_id: "u1", cells: ["2,2"] })]);
  });

  it("throws what the server refused", async () => {
    fake.failNext("location_map_regions", { message: "denied" });
    await expect(upsertLocationMapRegions([row])).rejects.toEqual(expect.objectContaining({ message: "denied" }));
  });
});

describe("reconcileSiteDoorEndpoints and a way out (#1468)", () => {
  const region = (id: string, space: string, cells: string[]) => ({
    id, site_location_id: "town", space_location_id: space, cells, region_role: "space", sort_order: 0,
  });
  const way = { id: "d1", from_location_id: "a", to_location_id: null, leads_out: true, edge_key: "1,0:W", segment: null };
  const seed = (regions: ReturnType<typeof region>[]) => {
    fake.seed("locations", [{ id: "a", parent_id: "town" }, { id: "b", parent_id: "town" }]);
    fake.seed("location_map_regions", regions);
    fake.seed("location_doors", [way]);
  };

  it("leaves it leading out while nothing is traced beyond it", async () => {
    seed([region("r1", "a", ["0,0"])]);
    await reconcileSiteDoorEndpoints("town");
    expect(fake.rows("location_doors")).toEqual([way]);
  });

  it("joins the two rooms once the far side is traced, which the database allows only without the flag", async () => {
    seed([region("r1", "a", ["0,0"]), region("r2", "b", ["1,0"])]);
    await reconcileSiteDoorEndpoints("town");
    expect(fake.rows("location_doors")).toEqual([expect.objectContaining({ to_location_id: "b", leads_out: false })]);
  });
});
