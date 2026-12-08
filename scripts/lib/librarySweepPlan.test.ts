import { describe, expect, it } from "vitest";
import { groupSrdStems, planSweep, stemBaseName, type SweepObject } from "./librarySweepPlan.ts";

const NOW = new Date("2026-12-08T12:00:00Z");
const hoursAgo = (h: number): string => new Date(NOW.getTime() - h * 3_600_000).toISOString();
const obj = (path: string, size = 10, ageHours = 100): SweepObject => ({ path, size, lastModified: hoursAgo(ageHours) });

describe("groupSrdStems", () => {
  it("plans only srd/ paths, so a user's file in the listing is never a candidate", () => {
    const user = "11111111-1111-4111-8111-111111111111/mine.webp";
    const result = groupSrdStems([obj("srd/a.webp"), obj(user), obj("library/x.webp"), obj("bases/y.webp")], NOW, 24);
    expect(result.groups.map((g) => g.stem)).toEqual(["srd/a"]);
    expect(result.foreign).toBe(3);
  });

  it("does not take a folder that merely starts with srd as shared art", () => {
    expect(groupSrdStems([obj("srdx/a.webp")], NOW, 24).groups).toEqual([]);
  });

  it("counts the variants of a stem in its bytes", () => {
    const result = groupSrdStems([obj("srd/a.webp", 100), obj("srd/a_w320.webp", 20), obj("srd/a_w640.webp", 40)], NOW, 24);
    expect(result.groups).toEqual([{ stem: "srd/a", files: 3, bytes: 160 }]);
  });

  it("keeps a stem written within the grace window", () => {
    const result = groupSrdStems([obj("srd/new.webp", 10, 23), obj("srd/old.webp", 10, 25)], NOW, 24);
    expect(result.groups.map((g) => g.stem)).toEqual(["srd/old"]);
    expect(result.recent).toBe(1);
  });

  it("keeps the whole stem when only a variant is fresh", () => {
    const result = groupSrdStems([obj("srd/a.webp", 10, 500), obj("srd/a_w320.webp", 10, 1)], NOW, 24);
    expect(result.groups).toEqual([]);
    expect(result.recent).toBe(1);
  });

  it("keeps the stem when the fresh variant is listed before the old original", () => {
    // The newest write decides, not the last one listed.
    const result = groupSrdStems([obj("srd/a_w320.webp", 10, 1), obj("srd/a.webp", 10, 500)], NOW, 24);
    expect(result.groups).toEqual([]);
  });

  it("keeps a stem whose date cannot be read", () => {
    const result = groupSrdStems([{ path: "srd/a.webp", size: 1, lastModified: "garbage" }], NOW, 24);
    expect(result.groups).toEqual([]);
  });

  it("sweeps srd/staging like the rest", () => {
    expect(groupSrdStems([obj("srd/staging/z.webp")], NOW, 24).groups.map((g) => g.stem)).toEqual(["srd/staging/z"]);
  });
});

describe("planSweep", () => {
  const groups = [
    { stem: "srd/used", files: 2, bytes: 30 },
    { stem: "srd/coded", files: 1, bytes: 5 },
    { stem: "srd/spare", files: 3, bytes: 70 },
  ];

  it("keeps a stem the database names", () => {
    const plan = planSweep(groups, new Set(["srd/used"]), "");
    expect(plan.unused.map((g) => g.stem)).not.toContain("srd/used");
    expect(plan.inUse).toBe(1);
  });

  it("keeps a stem the repo names", () => {
    const plan = planSweep(groups, new Set(), 'const art = "https://cdn/monster-images/srd/coded.webp";');
    expect(plan.unused.map((g) => g.stem)).not.toContain("srd/coded");
    expect(plan.namedInRepo).toBe(1);
  });

  it("reports the bytes of every variant of what is unused, and nothing else", () => {
    const plan = planSweep(groups, new Set(["srd/used"]), "coded");
    expect(plan.unused).toEqual([{ stem: "srd/spare", files: 3, bytes: 70 }]);
    expect(plan.reclaimableBytes).toBe(70);
  });

  it("never proves an empty file name unused", () => {
    const plan = planSweep([{ stem: "srd/", files: 1, bytes: 1 }], new Set(), "text");
    expect(plan.unused).toEqual([]);
  });
});

describe("stemBaseName", () => {
  it("is the last segment", () => {
    expect(stemBaseName("srd/staging/abc")).toBe("abc");
  });
});
