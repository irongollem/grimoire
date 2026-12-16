import { beforeEach, describe, expect, it, vi } from "vitest";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));

import { insertLootPlacements } from "./useQuestFlow";
import type { LootPlacementInsert } from "@/types/quest.types";

beforeEach(() => fake.reset());

const row = (sort_order: number): LootPlacementInsert => ({
  kind: "currency", campaign_id: "c1", location_id: "p1", beat_id: null, quest_id: null, item_id: null, library_item_id: null,
  quantity: 1, label: "Hoard", payload: { coins: { gp: 1 } }, sort_order,
});

describe("insertLootPlacements", () => {
  // Bug caught: rows written one request each, so a failure part way leaves the earlier ones saved and a retry doubles them.
  it("writes every row in one insert", async () => {
    await insertLootPlacements([row(0), row(1), row(2)]);
    const inserts = fake.calls.filter((c) => c.target === "loot_placements" && c.op === "insert");
    expect(inserts).toHaveLength(1);
    expect(inserts[0].payload).toHaveLength(3);
  });

  // Bug caught: a failed insert resolving as saved.
  it("throws the error", async () => {
    fake.failNext("loot_placements", { message: "check violated" });
    await expect(insertLootPlacements([row(0)])).rejects.toMatchObject({ message: "check violated" });
  });

  // Bug caught: an empty set sending an insert of nothing (a request error for no reason).
  it("sends nothing for no rows", async () => {
    await insertLootPlacements([]);
    expect(fake.calls).toHaveLength(0);
  });
});
