import { describe, expect, it } from "vitest";
import { packFiles, packVersionDiff, type PackRow } from "./dev-library-packs";

const pack = (pack_version: number, manifest: PackRow["manifest"], id = "row"): PackRow => ({
  id,
  pack_id: "wood-interior",
  pack_version,
  manifest,
});

const drawn = { assets: { doorLeaf: [{ url: "doorLeaf/0.webp", byteSize: 10 }] } };

describe("packFiles (#1466)", () => {
  it("names the files under the row and version the client reads them from", () => {
    expect(packFiles(pack(4, drawn, "abc"))).toEqual(["abc/v4/doorLeaf/0.webp"]);
  });

  it("skips a slot with no art and takes the motion overlays, each once", () => {
    const manifest = {
      assets: { floor: [{ url: "floor/0.webp" }] },
      motion: { terrainWater: [{ url: "motion/foam.webp" }, { url: "motion/foam.webp" }] },
    };
    expect(packFiles(pack(1, manifest, "abc"))).toEqual(["abc/v1/motion/foam.webp"]);
  });
});

describe("packVersionDiff (#1466)", () => {
  it("reports a stack on an older version", () => {
    expect(packVersionDiff([pack(1, drawn)], [pack(4, drawn)])).toEqual(["wood-interior: local v1, production v4"]);
  });

  it("reports an older version still published beside the current one", () => {
    expect(packVersionDiff([pack(1, drawn), pack(4, drawn)], [pack(4, drawn)])).toEqual([
      "wood-interior: local v1, v4, production v4",
    ]);
  });

  it("reports the same version with other art, and ignores key order", () => {
    const a = { assets: { x: [{ url: "x", byteSize: 1 }], y: [] } };
    const reordered = { assets: { y: [], x: [{ byteSize: 1, url: "x" }] } };
    expect(packVersionDiff([pack(4, a)], [pack(4, reordered)])).toEqual([]);
    expect(packVersionDiff([pack(4, a)], [pack(4, drawn)])).toEqual(["wood-interior: v4 on both, but the manifests differ"]);
  });
});
