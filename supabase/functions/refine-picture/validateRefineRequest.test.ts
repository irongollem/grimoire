import { describe, expect, it } from "vitest";
import { MAX_PNG_BYTES } from "../_shared/pngRequest";
import { MAX_INSTRUCTION_LENGTH, refinePrompt, validateRefineRequest } from "./validateRefineRequest";

const CAMPAIGN = "11111111-1111-4111-8111-111111111111";

/** A base64 PNG with a real signature and IHDR of the given size, padded with `extra` bytes. */
function png(width: number, height: number, extra = 0): string {
  const bytes = new Uint8Array(24 + extra);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

const base = { campaign_id: CAMPAIGN, size: "1024x1024", image_b64: png(8, 8), instruction: "make the cloak green" };

describe("validateRefineRequest", () => {
  it("accepts a request without a mask and drops fields it did not ask for", () => {
    const r = validateRefineRequest({ ...base, url: "https://evil.test/a.png", prompt: "my own prompt" });
    expect(r).toEqual({ ok: true, request: base });
  });

  it.each([null, "x", 4, []])("rejects a non-object body (%p)", (body) => {
    expect(validateRefineRequest(body)).toEqual({ ok: false, error: "invalid_body" });
  });

  // Bug: a campaign id that is not a uuid reached the DM lookup.
  it.each([["not a uuid", "c1"], ["missing", undefined], ["a path", "../campaigns"]])("rejects a campaign that is %s", (_l, campaign_id) => {
    expect(validateRefineRequest({ ...base, campaign_id })).toEqual({ ok: false, error: "invalid_body" });
  });

  // Bug: any size was priced and sent to OpenAI as is.
  it.each(["512x512", "2048x2048", "", undefined])("rejects the size %p", (size) => {
    expect(validateRefineRequest({ ...base, size })).toEqual({ ok: false, error: "invalid_size" });
  });

  it("refuses a picture that is not a PNG", () => {
    expect(validateRefineRequest({ ...base, image_b64: btoa("GIF89a plus some padding bytes here") })).toEqual({ ok: false, error: "invalid_image" });
  });

  // Bug: an instruction of only spaces or control characters was charged for and sent as an empty edit.
  it.each([["missing", undefined], ["not a string", 5], ["empty", ""], ["only spaces", "   "], ["only control characters", "\u0000\n\t\u007f"]])(
    "refuses an instruction that is %s",
    (_l, instruction) => {
      expect(validateRefineRequest({ ...base, instruction })).toEqual({ ok: false, error: "invalid_instruction" });
    },
  );

  // Bug: the untrimmed text, with newlines and NULs, went into the prompt.
  it("trims the instruction and strips control characters", () => {
    const r = validateRefineRequest({ ...base, instruction: "  make the\u0000 cloak\n green\u007f  " });
    expect(r).toEqual({ ok: true, request: { ...base, instruction: "make the cloak green" } });
  });

  // Bug: a long instruction was silently cut, so the DM paid for an edit that ignored the end of their words.
  it("refuses an instruction over the cap and accepts one exactly at it", () => {
    expect(validateRefineRequest({ ...base, instruction: "a".repeat(MAX_INSTRUCTION_LENGTH + 1) })).toEqual({ ok: false, error: "invalid_instruction" });
    expect(validateRefineRequest({ ...base, instruction: "a".repeat(MAX_INSTRUCTION_LENGTH) }).ok).toBe(true);
  });

  // Bug: padding made a too-long instruction look short enough, or control characters counted toward the cap.
  it("measures the cap after trimming and stripping", () => {
    const instruction = ` \u0000${"a".repeat(MAX_INSTRUCTION_LENGTH)}\n `;
    expect(validateRefineRequest({ ...base, instruction }).ok).toBe(true);
  });

  it.each([undefined, null, ""])("treats a mask of %p as no mask", (mask_b64) => {
    expect(validateRefineRequest({ ...base, mask_b64 })).toEqual({ ok: true, request: base });
  });

  it("keeps a mask of the picture's size", () => {
    const r = validateRefineRequest({ ...base, image_b64: png(64, 32), mask_b64: png(64, 32) });
    expect(r).toEqual({ ok: true, request: { ...base, image_b64: png(64, 32), mask_b64: png(64, 32) } });
  });

  // Bug: OpenAI refused a mismatched mask only after the credits were reserved.
  it("refuses a bad, oversized or mismatched mask", () => {
    expect(validateRefineRequest({ ...base, mask_b64: btoa("nope nope nope nope nope nope") })).toEqual({ ok: false, error: "invalid_mask" });
    expect(validateRefineRequest({ ...base, mask_b64: png(8, 8, MAX_PNG_BYTES) })).toEqual({ ok: false, error: "image_too_large" });
    expect(validateRefineRequest({ ...base, mask_b64: png(8, 9) })).toEqual({ ok: false, error: "mask_size_mismatch" });
  });
});

describe("refinePrompt", () => {
  // Bug: the masked-area sentence was sent with no mask (or left out with one), so the edit's scope was wrong.
  it("carries the instruction, and names the masked area only when masked", () => {
    expect(refinePrompt("make the cloak green", false)).toContain('"make the cloak green"');
    expect(refinePrompt("make the cloak green", false)).not.toMatch(/masked/);
    expect(refinePrompt("make the cloak green", true)).toMatch(/masked \(transparent\) area only/);
  });
});
