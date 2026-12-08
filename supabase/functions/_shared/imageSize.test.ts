import { describe, it, expect } from "vitest";
import { fetchImageDimensions, isValidStyleImageSize, readImageDimensions, readPngDimensions, STYLE_CHARGE_SIZE, STYLE_PIXEL_BUDGET, styleChargeSize } from "./imageSize.ts";
import { sizeMultiplier } from "./credit-math.ts";

/** Builds just enough of a PNG (signature + IHDR) for `readPngDimensions` —
 *  the bytes after IHDR's width/height are never read, so they're zeroed. */
function fakePng(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(29); // 8 signature + 4 length + 4 "IHDR" + 4 width + 4 height + 5 padding
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0); // signature
  bytes.set([0, 0, 0, 13], 8); // IHDR chunk length
  bytes.set([0x49, 0x48, 0x44, 0x52], 12); // "IHDR"
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return bytes;
}

describe("readPngDimensions", () => {
  it("reads width and height out of a PNG's IHDR chunk", () => {
    expect(readPngDimensions(fakePng(2560, 1440))).toEqual({ width: 2560, height: 1440 });
  });

  it("returns null for bytes with no PNG signature", () => {
    expect(readPngDimensions(new Uint8Array(32))).toBeNull();
    expect(readPngDimensions(new TextEncoder().encode("not a png at all, just text"))).toBeNull();
  });

  it("returns null for a buffer too short to hold IHDR", () => {
    expect(readPngDimensions(fakePng(100, 100).slice(0, 20))).toBeNull();
  });

  it("returns null for a degenerate zero-sized IHDR", () => {
    expect(readPngDimensions(fakePng(0, 100))).toBeNull();
    expect(readPngDimensions(fakePng(100, 0))).toBeNull();
  });
});

describe("isValidStyleImageSize", () => {
  it("accepts the pixel-budget sizes the client actually sends", () => {
    expect(isValidStyleImageSize(2560, 1440)).toBe(true); // 16:9, the full budget
    expect(isValidStyleImageSize(1920, 1920)).toBe(true); // square
    expect(isValidStyleImageSize(1104, 3312)).toBe(true); // 1:3 boundary
  });

  it("rejects a size that isn't a multiple of 16", () => {
    expect(isValidStyleImageSize(2561, 1440)).toBe(false);
    expect(isValidStyleImageSize(2560, 1441)).toBe(false);
  });

  it("rejects an aspect ratio outside 1:3..3:1", () => {
    expect(isValidStyleImageSize(3840, 1024)).toBe(false); // 3.75:1, too wide
    expect(isValidStyleImageSize(1024, 3840)).toBe(false); // 1:3.75, too tall
  });

  it("rejects an edge over 3840px", () => {
    expect(isValidStyleImageSize(3856, 1280)).toBe(false);
  });

  it("rejects a total pixel count outside [655360, 8294400]", () => {
    expect(isValidStyleImageSize(512, 512)).toBe(false); // 262,144 — too small
    expect(isValidStyleImageSize(3840, 3840)).toBe(false); // exceeds 4K's total even though each edge is legal
  });

  it("accepts the exact edges of the pixel budget and the edge cap", () => {
    expect(isValidStyleImageSize(1024, 640)).toBe(true); // 655,360 exactly
    expect(isValidStyleImageSize(1024, 624)).toBe(false); // 638,976
    expect(isValidStyleImageSize(3840, 2160)).toBe(true); // 8,294,400 exactly, and the 3840 edge itself
    expect(isValidStyleImageSize(3840, 2176)).toBe(false); // 8,355,840
    expect(isValidStyleImageSize(3312, 1104)).toBe(true); // 3:1 exactly
  });

  it("does not single out the square this endpoint used to always request", () => {
    expect(isValidStyleImageSize(1024, 1024)).toBe(true);
  });

  it("rejects non-integer or non-positive input", () => {
    expect(isValidStyleImageSize(1024.5, 1024)).toBe(false);
    expect(isValidStyleImageSize(0, 1024)).toBe(false);
    expect(isValidStyleImageSize(-1024, 1024)).toBe(false);
  });
});

describe("styleChargeSize", () => {
  it("prices a styling within the budget at the budget, so the charge is the price the DM was shown", () => {
    // The client fits the inn's 1.34:1 map to 2208x1648, a little under the
    // budget; charging that would bill one credit less than the modal said.
    expect(styleChargeSize(2208, 1648)).toBe(STYLE_CHARGE_SIZE);
    expect(styleChargeSize(2560, 1440)).toBe(STYLE_CHARGE_SIZE);
  });

  it("charges an upload larger than the budget for its own area, not the budget's", () => {
    expect(styleChargeSize(3840, 2160)).toBe("3840x2160");
  });

  it("prices the budget by its area, about 3.5 times a 1024 square", () => {
    const [w, h] = STYLE_CHARGE_SIZE.split("x").map(Number);
    expect(w! * h!).toBe(STYLE_PIXEL_BUDGET);
    expect(sizeMultiplier(STYLE_CHARGE_SIZE)).toBeCloseTo(3.52, 2);
  });
});

// Real minimal headers of each format, as the first bytes of a file.
function webpVp8x(width: number, height: number): Uint8Array {
  const b = new Uint8Array(30);
  b.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58, 10, 0, 0, 0, 0, 0, 0, 0], 0);
  const w = width - 1, h = height - 1;
  b.set([w & 255, (w >> 8) & 255, (w >> 16) & 255, h & 255, (h >> 8) & 255, (h >> 16) & 255], 24);
  return b;
}
function webpVp8l(width: number, height: number): Uint8Array {
  const b = new Uint8Array(30);
  b.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c, 10, 0, 0, 0, 0x2f], 0);
  new DataView(b.buffer).setUint32(21, ((width - 1) | ((height - 1) << 14)) >>> 0, true);
  return b;
}
function webpVp8(width: number, height: number): Uint8Array {
  const b = new Uint8Array(30);
  b.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20, 10, 0, 0, 0, 0, 0, 0, 0x9d, 0x01, 0x2a], 0);
  const v = new DataView(b.buffer);
  v.setUint16(26, width, true);
  v.setUint16(28, height, true);
  return b;
}
function jpeg(width: number, height: number, withApp0 = true): Uint8Array {
  const parts: number[] = [0xff, 0xd8];
  // A segment before the frame header, which the scan must hop over by its length.
  if (withApp0) parts.push(0xff, 0xe0, 0, 6, 0x4a, 0x46, 0x49, 0x46);
  parts.push(0xff, 0xc4, 0, 4, 0, 0); // a DHT: its marker is in the SOF range and is not a frame
  parts.push(0xff, 0xc2, 0, 11, 8, height >> 8, height & 255, width >> 8, width & 255, 1, 0, 0, 0);
  return new Uint8Array(parts);
}

describe("readImageDimensions", () => {
  it("reads a PNG", () => {
    expect(readImageDimensions(fakePng(2048, 1024))).toEqual({ width: 2048, height: 1024 });
  });

  // Bug caught: the +1 of the stored-minus-one canvas size forgotten, or the three bytes read as one.
  it("reads the three WebP forms", () => {
    expect(readImageDimensions(webpVp8x(4000, 3000))).toEqual({ width: 4000, height: 3000 });
    expect(readImageDimensions(webpVp8l(1920, 1080))).toEqual({ width: 1920, height: 1080 });
    expect(readImageDimensions(webpVp8(800, 600))).toEqual({ width: 800, height: 600 });
  });

  // Bug caught: width and height swapped, or the scan stopping at the first marker it does not know.
  it("reads a JPEG past the segments before its frame header, and not a DHT's lookalike marker", () => {
    expect(readImageDimensions(jpeg(1600, 900))).toEqual({ width: 1600, height: 900 });
    expect(readImageDimensions(jpeg(1600, 900, false))).toEqual({ width: 1600, height: 900 });
  });

  it("is null for a truncated header, whatever the format", () => {
    expect(readImageDimensions(webpVp8x(10, 10).slice(0, 26))).toBeNull();
    expect(readImageDimensions(webpVp8l(10, 10).slice(0, 22))).toBeNull();
    expect(readImageDimensions(jpeg(10, 10).slice(0, 20))).toBeNull();
    expect(readImageDimensions(new Uint8Array([0xff, 0xd8]))).toBeNull();
  });

  it("is null for bytes that are not an image", () => {
    expect(readImageDimensions(new TextEncoder().encode("<html>not a picture</html>"))).toBeNull();
    expect(readImageDimensions(new Uint8Array(0))).toBeNull();
  });
});

describe("fetchImageDimensions", () => {
  const reply = (body: Uint8Array, status: number) => async () => new Response(new Blob([new Uint8Array(body)]), { status });

  it("asks for the first 64 KiB only and reads the size from the reply, whole file or part", async () => {
    let asked: string | null = null;
    const fetcher = (async (_url: string | URL | Request, init?: RequestInit) => {
      asked = new Headers(init?.headers).get("Range");
      return new Response(new Blob([new Uint8Array(fakePng(640, 480))]), { status: 206 });
    }) as typeof fetch;
    expect(await fetchImageDimensions("https://x/map.png", fetcher)).toEqual({ width: 640, height: 480 });
    expect(asked).toBe("bytes=0-65535");
    expect(await fetchImageDimensions("https://x/map.png", reply(fakePng(640, 480), 200) as typeof fetch)).toEqual({ width: 640, height: 480 });
  });

  // Bug caught: an error page's body read as a picture.
  it("is null when the server answers with an error", async () => {
    expect(await fetchImageDimensions("https://x/map.png", reply(fakePng(640, 480), 404) as typeof fetch)).toBeNull();
  });

  // Bug caught: a server that ignores Range and sends a huge file read to the end.
  it("reads no more than 64 KiB of a reply", async () => {
    let pulled = 0;
    const chunk = new Uint8Array(16_384);
    chunk.set(jpeg(10, 10).slice(0, 2));
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += chunk.length;
        controller.enqueue(chunk);
      },
    });
    const fetcher = (async () => new Response(stream, { status: 200 })) as typeof fetch;
    expect(await fetchImageDimensions("https://x/big.jpg", fetcher)).toBeNull();
    expect(pulled).toBeLessThanOrEqual(65_536 + 16_384 * 2);
  });
});
