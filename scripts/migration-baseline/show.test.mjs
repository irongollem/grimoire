import { describe, expect, it } from "vitest";
import { findInHistory, findInTree } from "./show.mjs";

describe("findInTree", () => {
  it("matches the whole version, so 2026062900000 cannot pick 20260629000002's neighbour", () => {
    const names = ["20260629000021_other.sql", "20260629000002_fix.sql"];
    expect(findInTree("20260629000002", names)).toBe("20260629000002_fix.sql");
    expect(findInTree("2026062900000", names)).toBeUndefined();
  });
  it("never answers with the baseline that reused the version, so a citation of the folded migration does not open the 4 MB baseline", () => {
    expect(findInTree("20261203145401", ["20261203145401_baseline.sql"])).toBeUndefined();
  });
});

describe("findInHistory", () => {
  it("reads the file from the parent of the commit that deleted it, where it still existed", () => {
    const git = () => "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n\nsupabase/migrations/20260629000002_fix.sql\n";
    expect(findInHistory("20260629000002", git)).toEqual({ commit: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa^", path: "supabase/migrations/20260629000002_fix.sql" });
  });
  it("passes over a deleted baseline that shared the version and finds the migration itself", () => {
    const a = "a".repeat(40);
    const b = "b".repeat(40);
    const git = () => `${a}\n\nsupabase/migrations/20261203145401_baseline.sql\n${b}\n\nsupabase/migrations/20261203145401_infusions.sql\n`;
    expect(findInHistory("20261203145401", git)).toEqual({ commit: `${b}^`, path: "supabase/migrations/20261203145401_infusions.sql" });
  });
  it("says nothing was found rather than showing a commit with no path", () => {
    expect(findInHistory("20260629000002", () => "")).toBeNull();
  });
});
