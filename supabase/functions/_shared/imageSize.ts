/**
 * Reads a PNG's width/height straight from its IHDR chunk, without decoding
 * any pixels. `style-map` uses this to derive the size it requests from the
 * image provider from the image the client actually uploaded, rather than
 * trusting a client-supplied size field that could claim anything — the
 * client cannot ask for an arbitrary output size, because there is nothing
 * to ask with; the uploaded bytes are the only source of truth.
 *
 * PNG layout: an 8-byte signature, then IHDR as its very first chunk always:
 * a 4-byte length (13), the 4-byte type "IHDR", a 4-byte width (big-endian),
 * a 4-byte height (big-endian), then bit depth/color type/etc. Width sits at
 * byte offset 16, height at 20.
 */
export function readPngDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24) return null;
  const isPng =
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
  if (!isPng) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  if (width <= 0 || height <= 0) return null;
  return { width, height };
}

/**
 * The width and height of a PNG, WebP or JPEG from its first bytes alone, or null for anything else or a header cut
 * short. The Atlas reads a map picture's size in the browser (`useMapPictureSize`); the narrator's journey needs the
 * same size to turn a scale's fractions into a distance, and no column keeps it, so it is read off the file.
 */
export function readImageDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  const png = readPngDimensions(bytes);
  if (png !== null) return png;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (at: number, text: string): boolean => bytes.length >= at + text.length && [...text].every((c, i) => bytes[at + i] === c.charCodeAt(0));
  const sized = (width: number, height: number) => (width > 0 && height > 0 ? { width, height } : null);

  if (ascii(0, "RIFF") && ascii(8, "WEBP")) {
    if (ascii(12, "VP8X") && bytes.length >= 30) {
      // Canvas size is stored minus one, in three little-endian bytes each.
      return sized((bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)) + 1, (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)) + 1);
    }
    if (ascii(12, "VP8L") && bytes.length >= 25 && bytes[20] === 0x2f) {
      // 14 bits of width-1 then 14 bits of height-1, packed little-endian after the signature byte.
      const bits = view.getUint32(21, true);
      return sized((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1);
    }
    if (ascii(12, "VP8 ") && bytes.length >= 30 && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
      return sized(view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff);
    }
    return null;
  }

  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let at = 2;
    while (at + 4 <= bytes.length) {
      if (bytes[at] !== 0xff) return null;
      const marker = bytes[at + 1];
      if (marker === 0xff) { at += 1; continue; } // fill byte
      // Markers with no length: standalone ones.
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) { at += 2; continue; }
      const length = view.getUint16(at + 2, false);
      // SOF0-SOF15 except DHT (c4), JPG (c8) and DAC (cc) carry the frame size.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        if (at + 9 > bytes.length) return null;
        return sized(view.getUint16(at + 7, false), view.getUint16(at + 5, false));
      }
      if (length < 2) return null;
      at += 2 + length;
    }
  }
  return null;
}

/** How much of a picture's start holds its header; no more is asked for. */
const HEADER_BYTES = 65_536;

/**
 * The size of the picture at a URL, read from its first 64 KiB only (a Range request, which a server that ignores
 * answers with the whole file; the body is cut at the limit either way). Null when it cannot be fetched or read.
 */
/** Storage answers a 64 KiB range in well under a second; a URL that hangs must not hold up the narrator's turn. */
const HEADER_FETCH_TIMEOUT_MS = 5000;

export async function fetchImageDimensions(url: string, fetcher: typeof fetch = fetch): Promise<{ width: number; height: number } | null> {
  const response = await fetcher(url, { headers: { Range: `bytes=0-${HEADER_BYTES - 1}` }, redirect: "error", signal: AbortSignal.timeout(HEADER_FETCH_TIMEOUT_MS) });
  if (response.status !== 200 && response.status !== 206) {
    await response.body?.cancel();
    return null;
  }
  const reader = response.body?.getReader();
  if (reader === undefined) return null;
  const head = new Uint8Array(HEADER_BYTES);
  let filled = 0;
  while (filled < HEADER_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    const take = Math.min(value.length, HEADER_BYTES - filled);
    head.set(value.subarray(0, take), filled);
    filled += take;
  }
  await reader.cancel();
  return readImageDimensions(head.subarray(0, filled));
}

/**
 * OpenAI's `gpt-image` size constraints for the `style-map` endpoint (per
 * OpenAI's image-generation guide, 26 Sep 2026): width/height must be
 * multiples of 16, aspect ratio between 1:3 and 3:1, neither edge over
 * 3840px, and total pixels between 655,360 and 8,294,400 (4K px). The
 * client is expected to have already fit its render to this window
 * (`src/cartographer/public/lib/bake.ts`'s `fitStyleInputCanvas`); this is the
 * server-side re-check that rejects a request whose actual uploaded image
 * doesn't satisfy these rules, rather than forwarding it to a paid provider
 * call that would itself reject or mishandle it.
 */
export function isValidStyleImageSize(width: number, height: number): boolean {
  if (!Number.isInteger(width) || !Number.isInteger(height)) return false;
  if (width <= 0 || height <= 0) return false;
  if (width % 16 !== 0 || height % 16 !== 0) return false;
  if (width > 3840 || height > 3840) return false;
  const total = width * height;
  if (total < 655_360 || total > 8_294_400) return false;
  const aspect = width / height;
  if (aspect < 1 / 3 || aspect > 3) return false;
  return true;
}

/**
 * The AI map styler's pixel budget: every styling is rendered at this many
 * pixels, at the map's own aspect (`chooseStyleImageSize` in
 * `src/cartographer/public/lib/bake.ts` spends it, rounding each edge down to 16).
 */
export const STYLE_PIXEL_BUDGET = 2560 * 1440;

/** The size a styling is priced at when it stays within the budget. */
export const STYLE_CHARGE_SIZE = "2560x1440";

/**
 * The size `style-map` charges a styling at. Image renders are priced by area
 * like every other image generator (`sizeMultiplier`), and a styling is about
 * 3.5 times a 1024 square, so a flat per-render price sold it below cost
 * (8 Nov 2026). An honest client always sends at most the budget and pays the
 * budget's price, which is the price the DM was shown before generating; an
 * upload larger than the budget, which `isValidStyleImageSize` still accepts,
 * pays for its own area.
 */
export function styleChargeSize(width: number, height: number): string {
  return width * height > STYLE_PIXEL_BUDGET ? `${width}x${height}` : STYLE_CHARGE_SIZE;
}
