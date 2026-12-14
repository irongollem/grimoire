import { beforeEach, describe, expect, it, vi } from "vitest";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));

import { claimNextRollEffects } from "./useNextRollEffects";

describe("claimNextRollEffects", () => {
  beforeEach(() => fake.reset());

  it("returns the ids the server removed, and none the server did not", async () => {
    fake.onRpc("take_next_roll_effects", () => ["e1"]);
    expect(await claimNextRollEffects("m1", ["e1", "e2"])).toEqual(["e1"]);
  });

  // Bug caught: the error dropped, so a refused claim read as "nothing to claim" and the roll looked as if it lost a race.
  it("throws the server's refusal instead of reading it as an empty claim", async () => {
    fake.onRpc("take_next_roll_effects", () => ["e1"]);
    fake.failNext("take_next_roll_effects", { message: "not yours", code: "42501" });
    await expect(claimNextRollEffects("m1", ["e1"])).rejects.toThrow("not yours");
  });
});
