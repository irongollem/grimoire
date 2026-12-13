import type { DecodedImage } from "@/illuminator/lib/textureOverlay";

/** Loads a picture by URL into something a canvas can draw. Injected so the pipeline runs anywhere. */
export type LoadImage = (url: string) => Promise<DecodedImage>;

/* The main thread loads with `loadPicture` (`src/lib/loadPicture.ts`), an <img> read with CORS. */

/** Worker: no <img> there, so fetch the bytes and decode them to a bitmap. */
export const loadBitmapImage: LoadImage = async (url) => {
  const res = await fetch(url, { mode: "cors" });
  if (!res.ok) throw new Error(`could not load ${url} (${res.status})`);
  return createImageBitmap(await res.blob());
};
