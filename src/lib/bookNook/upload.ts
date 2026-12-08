import { toWebP } from "@/lib/mediaConvert";
import { uploadToBucket, contentAddressedName } from "@/lib/storage";

/**
 * Stores a nook image (a cut-out, a backdrop or the still) as WebP under the owner's prefix:
 * `location-images/{userId}/nooks/{sha256}.webp`. Never under `srd/`: this is user content.
 * Returns the public URL.
 */
export async function uploadNookImage(blob: Blob, nookId: string, userId: string): Promise<string> {
  const webp = await toWebP(new File([blob], "nook.png", { type: blob.type }), 4096);
  // toWebP hands the original back when it cannot decode or encode; storing that as WebP would be a lie.
  if (webp.type !== "image/webp") throw new Error("the nook image could not be converted to WebP");
  const url = await uploadToBucket({
    bucket: "locationImages",
    blob: webp,
    path: `${userId}/nooks/${nookId}/${await contentAddressedName(webp)}.webp`,
    contentAddressed: true,
    contentType: "image/webp",
  });
  if (!url) throw new Error("the nook image could not be stored");
  return url;
}

/**
 * Stores an own frame as WebP at `location-images/{userId}/nooks/frames/{sha256}.webp`. Not in a nook's folder on
 * purpose: a frame is the DM's and reused across nooks, and `nookFiles` deletes only what runs through
 * `/nooks/{nookId}/`, so deleting the first nook that used it cannot break the others.
 */
export async function uploadNookFrame(blob: Blob, userId: string): Promise<string> {
  const webp = await toWebP(new File([blob], "frame.png", { type: blob.type }), 4096);
  if (webp.type !== "image/webp") throw new Error("the frame could not be converted to WebP");
  const url = await uploadToBucket({
    bucket: "locationImages",
    blob: webp,
    path: `${userId}/nooks/frames/${await contentAddressedName(webp)}.webp`,
    contentAddressed: true,
    contentType: "image/webp",
  });
  if (!url) throw new Error("the frame could not be stored");
  return url;
}
