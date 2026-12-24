import { UPLOAD_SCHEMA_VERSIONS, type TilePackManifest } from "../../../src/cartographer/public/lib/packSchema.ts";

/** Whether a manifest sent to `register_upload` is of a kind taken at all, before its tiles are checked. */
export function isUploadManifest(manifest: TilePackManifest | undefined): manifest is TilePackManifest {
  return !!manifest && UPLOAD_SCHEMA_VERSIONS.includes(manifest.schema_version) && manifest.base_tile_size === 128 && manifest.pack_id.startsWith("custom-");
}
