/**
 * Pure request-body validation and prompt for refine-picture (#278), colocated so it can be unit-tested
 * without Deno's `serve`/`createClient`, like illuminate-picture/validateIlluminateRequest.ts.
 *
 * The picture arrives as base64 PNG the client drew from its own canvas; the server never fetches a URL the
 * client names. An optional mask travels with it, the same size as the picture, because OpenAI refuses a
 * mismatched mask only after the credits are reserved.
 */
import { checkPng, pngSize } from "../_shared/pngRequest.ts";
import { UUID_RE as UUID } from "../_shared/uuid.ts";

/** The oblongs OpenAI's edit endpoint accepts; the client picks the nearest to the picture. */
export const REFINE_SIZES = ["1024x1024", "1536x1024", "1024x1536"] as const;
export type RefineSize = (typeof REFINE_SIZES)[number];

/** The longest instruction a DM may send; the client caps its field at the same number. */
export const MAX_INSTRUCTION_LENGTH = 500;

export interface RefineRequest {
  campaign_id: string;
  size: RefineSize;
  image_b64: string;
  /** Transparent where the change goes. Absent when the whole picture may change. */
  mask_b64?: string;
  /** The DM's words, trimmed and stripped of control characters. */
  instruction: string;
}

export type RefineValidation =
  | { ok: true; request: RefineRequest }
  | { ok: false; error: string };

// ASCII control characters (tab, newline and DEL included): an instruction is one line of plain words.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;

/** Validates the parsed JSON body of a `refine-picture` request. */
export function validateRefineRequest(body: unknown): RefineValidation {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "invalid_body" };
  const { campaign_id, size, image_b64, mask_b64, instruction } = body as Record<string, unknown>;

  if (typeof campaign_id !== "string" || !UUID.test(campaign_id)) return { ok: false, error: "invalid_body" };
  if (typeof size !== "string" || !(REFINE_SIZES as readonly string[]).includes(size)) {
    return { ok: false, error: "invalid_size" };
  }

  const image = checkPng(image_b64);
  if ("error" in image) return { ok: false, error: image.error };

  if (typeof instruction !== "string") return { ok: false, error: "invalid_instruction" };
  const cleaned = instruction.replace(CONTROL_CHARS, "").trim();
  if (cleaned.length < 1 || cleaned.length > MAX_INSTRUCTION_LENGTH) return { ok: false, error: "invalid_instruction" };

  const request: RefineRequest = {
    campaign_id, size: size as RefineSize, image_b64: image_b64 as string, instruction: cleaned,
  };

  if (mask_b64 !== undefined && mask_b64 !== null && mask_b64 !== "") {
    const mask = checkPng(mask_b64);
    if ("error" in mask) return { ok: false, error: mask.error === "image_too_large" ? "image_too_large" : "invalid_mask" };
    const a = pngSize(image.header);
    const b = pngSize(mask.header);
    if (a.width !== b.width || a.height !== b.height) return { ok: false, error: "mask_size_mismatch" };
    request.mask_b64 = mask_b64 as string;
  }
  return { ok: true, request };
}

/** The prompt, built from fixed text in this file around the DM's instruction, which is delimited in quotes. */
export function refinePrompt(instruction: string, masked: boolean): string {
  const scope = masked
    ? " Make the change in the masked (transparent) area only and leave everything outside it untouched."
    : "";
  return (
    "Edit the attached picture. Make only this change, given in quotes: " +
    `"${instruction}".${scope} ` +
    "Keep everything the change does not mention exactly as it is: the same composition and framing, the same " +
    "subjects, poses and faces, the same colours, light and painting style. Add no lettering, border or frame."
  );
}
