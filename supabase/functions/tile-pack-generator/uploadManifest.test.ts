import { describe, expect, it } from "vitest";
import { isUploadManifest } from "./uploadManifest";
import type { TilePackManifest } from "../../../src/cartographer/public/lib/packSchema";

const manifest = (over: Partial<TilePackManifest>) => ({ schema_version: 5, base_tile_size: 128, pack_id: "custom-a", ...over }) as TilePackManifest;

describe("isUploadManifest", () => {
  it("takes schema 4 and 5 and nothing older or newer", () => {
    expect([3, 4, 5, 6].map((schema_version) => isUploadManifest(manifest({ schema_version })))).toEqual([false, true, true, false]);
  });

  it("refuses another tile size, a library-style id and no manifest", () => {
    expect(isUploadManifest(manifest({ base_tile_size: 256 as TilePackManifest["base_tile_size"] }))).toBe(false);
    expect(isUploadManifest(manifest({ pack_id: "town" }))).toBe(false);
    expect(isUploadManifest(undefined)).toBe(false);
  });
});
