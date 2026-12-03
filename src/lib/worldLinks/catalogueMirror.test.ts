import { describe, expect, it } from "vitest";
import { seededRows } from "@/test/schemaSnapshot";
import { catalogueRows, WORLD_LINK_PAIRS } from "@edge-shared/worldLinkCatalogue.ts";

/**
 * The database refuses a link whose type is not in `private.world_link_types`; the
 * client offers only what the catalogue module lists. This holds the two equal:
 * the rows a fresh database holds must be exactly the module's rows.
 */
function seededCatalogue(): string[] {
  const rows = seededRows<{ from_kind: string; to_kind: string; type: string; is_symmetric: boolean }>("private.world_link_types");
  expect(rows.length).toBeGreaterThan(0);
  return rows.map((r) => `${r.from_kind}|${r.to_kind}|${r.type}|${r.is_symmetric}`);
}

describe("world link catalogue", () => {
  it("is seeded into the database exactly as the module lists it", () => {
    const fromModule = catalogueRows().map((r) => `${r.from_kind}|${r.to_kind}|${r.type}|${r.symmetric}`);
    expect(seededCatalogue().sort()).toEqual(fromModule.sort());
  });

  it("names every type once per pair, with a word each way", () => {
    for (const pair of WORLD_LINK_PAIRS) {
      const keys = [...pair.types.map((t) => t.key), ...(pair.records ?? []).map((r) => r.key)];
      expect(new Set(keys).size, pair.pair).toBe(keys.length);
      for (const t of pair.types) {
        expect(t.forward.length, `${pair.pair}.${t.key}`).toBeGreaterThan(0);
        expect(t.reverse.length, `${pair.pair}.${t.key}`).toBeGreaterThan(0);
        if (t.symmetric) expect(t.reverse, `${pair.pair}.${t.key}`).toBe(t.forward);
      }
    }
  });

  it("never lets two pairs claim the same two kinds", () => {
    const seen = new Set<string>();
    for (const pair of WORLD_LINK_PAIRS) {
      for (const from of pair.from) {
        for (const to of pair.to) {
          const key = `${from}>${to}`;
          expect(seen.has(key), key).toBe(false);
          seen.add(key);
        }
      }
    }
  });
});
