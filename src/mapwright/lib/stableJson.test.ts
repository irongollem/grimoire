import { describe, expect, it } from "vitest";
import { stableJson } from "@/mapwright/lib/stableJson";

describe("stableJson", () => {
  it("ignores key order at every depth (bug: one recipe under two keys)", () => {
    expect(stableJson({ b: [{ d: 1, c: 2 }], a: null })).toBe(stableJson({ a: null, b: [{ c: 2, d: 1 }] }));
  });

  it("keeps array order (bug: strokes painted in another order share a town)", () => {
    expect(stableJson([1, 2])).not.toBe(stableJson([2, 1]));
  });

  it("drops an undefined field as JSON does (bug: an absent site and an unset one differ)", () => {
    expect(stableJson({ a: 1, site: undefined })).toBe(stableJson({ a: 1 }));
  });
});
