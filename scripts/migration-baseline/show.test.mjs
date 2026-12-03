import { describe, expect, it } from "vitest";
import { findInHistory, findInTree } from "./show.mjs";

describe("findInTree", () => {
  it("matches the whole version, so 2026062900000 cannot pick 20260629000002's neighbour", () => {
    const names = ["20260629000021_other.sql", "20260629000002_fix.sql"];
    expect(findInTree("20260629000002", names)).toBe("20260629000002_fix.sql");
    expect(findInTree("2026062900000", names)).toBeUndefined();
  });
});

describe("findInHistory", () => {
  it("reads the file from the parent of the commit that deleted it, where it still existed", () => {
    const git = () => "abc123\n\nsupabase/migrations/20260629000002_fix.sql\n";
    expect(findInHistory("20260629000002", git)).toEqual({ commit: "abc123^", path: "supabase/migrations/20260629000002_fix.sql" });
  });
  it("says nothing was found rather than showing a commit with no path", () => {
    expect(findInHistory("20260629000002", () => "")).toBeNull();
  });
});
