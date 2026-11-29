import { beforeEach, describe, expect, it, vi } from "vitest";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));

import { fetchBackstoryOpening, saveBackstoryOpening } from "./backstoryOpening";

beforeEach(() => fake.reset());

describe("fetchBackstoryOpening", () => {
  // Bug caught: no row (nothing written yet, or a caller RLS shows nothing) thrown as an error, so a new character's editor failed.
  it("is null when there is no row", async () => {
    expect(await fetchBackstoryOpening("pm1")).toBeNull();
  });

  // Bug caught: the read not scoped to the member, so another character's opening came back.
  it("returns this character's opening and not another's", async () => {
    fake.seed("party_member_backstories", [
      { party_member_id: "pm2", opening: "other" },
      { party_member_id: "pm1", opening: "mine" },
    ]);
    expect(await fetchBackstoryOpening("pm1")).toBe("mine");
  });

  // Bug caught: `data` destructured alone, so a failed read looked like "no opening" and an autosave then overwrote it.
  it("throws a read error instead of answering null", async () => {
    fake.failNext("party_member_backstories", { message: "boom" });
    await expect(fetchBackstoryOpening("pm1")).rejects.toThrow("boom");
  });
});

describe("saveBackstoryOpening", () => {
  // Bug caught: an insert instead of an upsert, so the second save of an opening hit the unique party_member_id.
  it("creates the row, then updates the same row", async () => {
    await saveBackstoryOpening("pm1", "first");
    await saveBackstoryOpening("pm1", "second");
    expect(fake.rows("party_member_backstories")).toEqual([expect.objectContaining({ party_member_id: "pm1", opening: "second" })]);
  });

  // Bug caught: a refused write swallowed, so the editor said "Saved" over nothing.
  it("throws a write error", async () => {
    fake.failNext("party_member_backstories", { message: "denied", code: "42501" });
    await expect(saveBackstoryOpening("pm1", "x")).rejects.toThrow("denied");
  });
});
