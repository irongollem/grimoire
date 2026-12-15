import { beforeEach, describe, expect, it, vi } from "vitest";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));

import { claimRecapNote, fetchRecapNote } from "./recapNote";

const pointer = () => fake.rows("campaign_sessions").map((r) => r.recap_note_id);

beforeEach(() => {
  fake.reset();
  fake.seed("notes", [{ id: "first", session_id: "s1" }, { id: "late", session_id: "s1" }]);
});

describe("claimRecapNote (#1437)", () => {
  // Bug caught: a second note claiming the session took the recap off the note already there.
  it("leaves a named recap standing and answers it", async () => {
    fake.seed("campaign_sessions", [{ id: "s1", recap_note_id: "first" }]);
    expect(await claimRecapNote("s1", "late")).toBe("first");
    expect(pointer()).toEqual(["first"]);
  });

  it("names the note when the session has none", async () => {
    fake.seed("campaign_sessions", [{ id: "s1", recap_note_id: null }]);
    expect(await claimRecapNote("s1", "late")).toBe("late");
    expect(pointer()).toEqual(["late"]);
  });

  // Bug caught: the recap read as "a note with this session_id", which any note written that evening has.
  it("reads the pointed note, and nothing when none is named", async () => {
    fake.seed("campaign_sessions", [{ id: "s1", recap_note_id: "late" }, { id: "s2", recap_note_id: null }]);
    expect((await fetchRecapNote("s1"))?.id).toBe("late");
    expect(await fetchRecapNote("s2")).toBeNull();
  });
});
