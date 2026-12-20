import { beforeEach, describe, expect, it, vi } from "vitest";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));

import { upsertLocationMapRegions } from "./useLocationMapRegions";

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
