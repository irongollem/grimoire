import { describe, expect, it } from "vitest";
import { normalizeLibraryItem } from "./normalizeLibraryItem";

describe("normalizeLibraryItem", () => {
  // Bug caught: a library entry folded onto bases read as a plain item once its `bases` column was dropped on the way to the reader, so it could not be held on a base.
  it("passes the bases list through and adds no user, campaign or content", () => {
    const bases = { items: [{ item: "srd_longsword" }] };
    const item = normalizeLibraryItem({ id: "srd_flame_tongue", name: "Flame Tongue", bases });
    expect(item.bases).toEqual(bases);
    expect(item).toMatchObject({ user_id: "", campaign_id: null, content: null });
  });
});
