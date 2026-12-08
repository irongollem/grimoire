import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  upload: vi.fn(),
  log: vi.fn(),
  ack: vi.fn(),
  buildMask: vi.fn(),
  campaign: { isAiEnabled: true, activeCampaign: { id: "campaign-1" } as { id: string } | null },
}));

vi.mock("@/lib/supabase", () => ({ supabase: { functions: { invoke: mocks.invoke } } }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => mocks.campaign }));
vi.mock("@/composables/useImageUpload", () => ({ useImageUpload: () => ({ upload: mocks.upload }) }));
vi.mock("@/composables/ai/useImageGenerationLog", async (orig) => ({
  ...(await orig<typeof import("@/composables/ai/useImageGenerationLog")>()),
  useImageGenerationLog: () => ({ logImageGeneration: mocks.log }),
}));
vi.mock("@/composables/ai/useLikenessGate", () => ({ useLikenessGate: () => ({ ensureLikenessAck: mocks.ack }) }));
vi.mock("@/composables/ai/useAiCredits", () => ({ useAiCredits: () => ({ costOf: (_k: string) => 50 }) }));
vi.mock("@/composables/ai/useProviderConfig", () => ({ useProviderConfig: () => ({ imageMultiplierFor: () => 1 }) }));
vi.mock("@/lib/loadPicture", () => ({ loadPicture: async () => ({}) }));
vi.mock("@/scriptorium/illuminator/lib/aiPictureCanvas", () => ({
  preparePicture: async () => ({ image: new Blob(["png"]), size: "1024x1024" }),
}));
vi.mock("@/lib/blobToBase64", () => ({ blobToBase64: async () => "B64" }));
vi.mock("@/ai/refineMask", async (orig) => ({
  ...(await orig<typeof import("@/ai/refineMask")>()),
  buildRefineMask: mocks.buildMask,
}));

import { useRefinePicture, useRefinePictureCost } from "./useRefinePicture";

const PAINTED = { brush: { data: new Uint8ClampedArray([0, 0, 0, 255]), width: 1, height: 1 } };
const BLANK = { brush: { data: new Uint8ClampedArray([0, 0, 0, 0]), width: 1, height: 1 } };
const base = { pictureUrl: "https://cdn/a.webp", instruction: "make the cloak green", bucket: "monster-images" as const };

describe("useRefinePicture", () => {
  beforeEach(() => {
    for (const m of [mocks.invoke, mocks.upload, mocks.log, mocks.ack, mocks.buildMask]) m.mockReset();
    mocks.campaign.isAiEnabled = true;
    mocks.campaign.activeCampaign = { id: "campaign-1" };
    mocks.ack.mockResolvedValue(true);
    mocks.invoke.mockResolvedValue({ data: { image_b64: btoa("webp") }, error: null });
    mocks.upload.mockResolvedValue("https://cdn/new.webp");
    mocks.buildMask.mockResolvedValue(new Blob(["mask"]));
    vi.stubGlobal("createImageBitmap", async () => ({ width: 512, height: 512, close: () => {} }));
  });

  it("returns null with no error and sends nothing when the DM declines the likeness notice", async () => {
    mocks.ack.mockResolvedValue(false);
    const { refine, error } = useRefinePicture();
    expect(await refine(base)).toBeNull();
    expect(error.value).toBeNull();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("refuses a blank instruction before the likeness notice or any request, so nobody pays for an empty edit", async () => {
    const { refine, error } = useRefinePicture();
    expect(await refine({ ...base, instruction: "   " })).toBeNull();
    expect(error.value).toBe("Say what should change.");
    expect(mocks.ack).not.toHaveBeenCalled();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("ignores a second refine while one is running, so a double click is not charged twice", async () => {
    const { refine } = useRefinePicture();
    const first = refine(base);
    expect(await refine(base)).toBeNull();
    await first;
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });

  it("refuses when AI is off for the campaign, before any request", async () => {
    mocks.campaign.isAiEnabled = false;
    const { refine, error } = useRefinePicture();
    expect(await refine(base)).toBeNull();
    expect(error.value).toBe("AI features are disabled for this campaign.");
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("sends the trimmed instruction and no mask when nothing was painted", async () => {
    const { refine } = useRefinePicture();
    await refine({ ...base, instruction: "  make the cloak green  ", brush: BLANK });
    const body = mocks.invoke.mock.calls[0][1].body;
    expect(mocks.invoke.mock.calls[0][0]).toBe("refine-picture");
    expect(body).toMatchObject({ campaign_id: "campaign-1", size: "1024x1024", instruction: "make the cloak green" });
    expect(body.mask_b64).toBeUndefined();
    expect(mocks.buildMask).not.toHaveBeenCalled();
  });

  it("sends a mask sized to the prepared picture when an area was painted", async () => {
    const { refine } = useRefinePicture();
    await refine({ ...base, brush: PAINTED });
    expect(mocks.buildMask).toHaveBeenCalledWith(PAINTED.brush, { width: 512, height: 512 });
    expect(mocks.invoke.mock.calls[0][1].body.mask_b64).toBe("B64");
  });

  it("uploads to the entity bucket, logs a Gallery row for a Gallery kind and returns the url", async () => {
    const { refine } = useRefinePicture();
    const url = await refine({ ...base, aiKind: "npc_portrait", targetId: "n1" });
    expect(url).toBe("https://cdn/new.webp");
    expect(mocks.log).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "npc_portrait", imageUrl: url, targetId: "n1", prompt: "make the cloak green", size: "1024x1024" }),
    );
  });

  it("logs nothing for a kind the Gallery does not know, but still returns the url", async () => {
    const { refine } = useRefinePicture();
    expect(await refine({ ...base, aiKind: "not_a_gallery_kind" })).toBe("https://cdn/new.webp");
    expect(mocks.log).not.toHaveBeenCalled();
  });

  it("reports the server's message and returns null when the edit fails", async () => {
    mocks.invoke.mockResolvedValue({ data: { image_b64: null, error: "Nope" }, error: null });
    const { refine, error } = useRefinePicture();
    expect(await refine(base)).toBeNull();
    expect(error.value).toBe("Nope");
    expect(mocks.upload).not.toHaveBeenCalled();
  });
});

describe("useRefinePictureCost", () => {
  it("is the entity_refine price at the size", () => {
    expect(useRefinePictureCost().costFor("1024x1024")).toBe(50);
  });
});
