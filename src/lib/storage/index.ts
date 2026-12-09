/**
 * Centralised storage bucket registry + upload helpers.
 *
 * `@/lib/storage` was a single module until #577 stage 2 gave it a second
 * backing store; splitting it kept the file under the 600-line guidance in
 * CLAUDE.md while leaving every existing import site untouched. The public API
 * is exactly what it was — this barrel is the module's boundary, and nothing
 * outside it should reach into a sibling file directly.
 *
 *   buckets.ts  the registry: ids, limits, MIME allowlists, variant widths
 *   urls.ts     building and parsing public URLs (origin shape + CDN shape)
 *   upload.ts   uploads, size variants, XMP provenance inheritance, backfill
 *   list.ts     merged both-stores enumeration of a user's own objects
 *   sweep.ts    the variant sweep: which stored images lack size variants
 *   storageFull.ts  the "storage full" signal an upload raises
 *   imageProvenance.ts  per-image AI provenance registry (#935)
 *   r2.ts       the R2 transport: presigned PUTs and listing
 *   release.ts  the browser's only delete of a stored file: the server's, refused while any row names it (#1422)
 */

export {
  BUCKETS,
  VARIANT_WIDTHS,
  variantPath,
  type BucketKey,
  type BucketId,
  type VariantWidth,
} from "./buckets";

export {
  getPublicUrl,
  isBucketUrl,
  parsePublicUrl,
} from "./urls";

export {
  uploadToBucket,
  contentAddressedName,
  uploadWithVariants,
  readEmbeddedXmp,
  inheritXmpIntoVariant,
  backfillVariants,
  healVariants,
} from "./upload";

export { listOwnedPaths, listPathsUnder } from "./list";
export { planVariantSweep, sweepTargets, targetLabel, type SweepTarget, type MissingVariants } from "./sweep";

export {
  imageProvenanceKey,
  loadImageProvenance,
  type ImageProvenanceKey,
} from "./imageProvenance";

export { onStorageFull } from "./storageFull";

export { releaseStoredFile, releaseStoredUrl, releaseStoredUrls, type ReleaseOutcome } from "./release";
