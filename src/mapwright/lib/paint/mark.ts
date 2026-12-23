/*
 * The AI mark on a painting (#1456, M3d). Laying the lettering on re-encodes the picture, which drops the server's
 * XMP packet, so it is read from the raw result first and written back with `edited` set. The upload then registers
 * the painting in the provenance registry from the bytes.
 */
import { readEmbeddedXmp } from "@/lib/storage";
import { encodeWebp } from "@/lib/webpEncode";
import { embedXmpInWebp } from "@edge-shared/provenance/embed.ts";
import { sniffImageFormat } from "@edge-shared/provenance/sniff.ts";
import type { AiProvenance } from "@edge-shared/provenance/types.ts";
import { buildXmpPacket, parseXmpPacket } from "@edge-shared/provenance/xmp.ts";

const QUALITY = 0.92;

/** The model's picture and its mark. An unmarked one is refused: it could not be disclosed once stored. */
export async function readPainting(b64: string): Promise<{ picture: Blob; mark: AiProvenance }> {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  // From the bytes: Gemini answers in PNG, OpenAI in WebP.
  const type = sniffImageFormat(bytes);
  const picture = type && new Blob([bytes], { type });
  const packet = picture && (await readEmbeddedXmp(picture));
  const mark = packet ? parseXmpPacket(packet) : null;
  if (!picture || !mark) throw new Error("Could not confirm the AI label for this picture, so it was not saved. Try again.");
  return { picture, mark };
}

export async function encodeMarked(canvas: HTMLCanvasElement, mark: AiProvenance): Promise<Blob> {
  const webp = await encodeWebp(canvas, QUALITY);
  const marked = embedXmpInWebp(new Uint8Array(await webp.arrayBuffer()), buildXmpPacket({ ...mark, edited: true }));
  return new Blob([new Uint8Array(marked)], { type: "image/webp" });
}
