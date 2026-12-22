import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

const toWebP = vi.hoisted(() => vi.fn());
const uploadWithVariants = vi.hoisted(() => vi.fn());
vi.mock("@/lib/mediaConvert", () => ({ toWebP }));
vi.mock("@/lib/storage", async (orig) => ({
  ...(await orig<typeof import("@/lib/storage")>()),
  uploadWithVariants,
  uploadToBucket: uploadWithVariants,
}));
const auth = vi.hoisted(() => ({ user: { id: "u1" } }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => auth }));

import { useImageUpload } from "./useImageUpload";

describe("useImageUpload maxPx", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    toWebP.mockReset().mockResolvedValue(new File(["x"], "a.webp", { type: "image/webp" }));
    uploadWithVariants.mockReset().mockResolvedValue("https://cdn/x.webp");
  });

  // #1125 decision 6: a map still asks for 4096 px; every other caller keeps the 1920 default.
  it("passes the caller's long-edge limit on to the re-encode", async () => {
    await useImageUpload("location-images", { maxPx: 4096 }).upload(new File(["y"], "m.png"));
    expect(toWebP.mock.calls[0][1]).toBe(4096);
  });

  it("leaves the limit unset for callers that did not ask, so toWebP keeps its 1920 default", async () => {
    await useImageUpload("location-images").upload(new File(["y"], "m.png"));
    expect(toWebP.mock.calls[0][1]).toBeUndefined();
  });
});

describe("useImageUpload folderPrefix", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    toWebP.mockReset().mockResolvedValue(new File(["x"], "a.webp", { type: "image/webp" }));
    uploadWithVariants.mockReset().mockResolvedValue("https://cdn/x.webp");
  });

  // Bug: an admin's AI art for a library monster landed under the admin's own uuid, so the canonical URL
  // belonged to one account (CLAUDE.md, Storage Path Convention).
  it("stores under the prefix the caller names, read when the upload runs", async () => {
    let prefix: string | undefined = undefined;
    const { upload } = useImageUpload("monster-images", { folderPrefix: () => prefix });
    prefix = "srd";
    await upload(new File(["y"], "m.png"));
    expect(uploadWithVariants.mock.calls[0][0].folderPrefix).toBe("srd");
  });

  it("names the prefixed path itself for a bucket without variants", async () => {
    await useImageUpload("asset-images", { folderPrefix: "srd" }).upload(new File(["y"], "m.png"));
    expect(uploadWithVariants.mock.calls[0][0].path).toMatch(/^srd\/[0-9a-f-]+\.webp$/);
  });
});

describe("useImageUpload account", () => {
  // Bug: an account switch during the conversion filed the picture in the next account's folder.
  it("uploads under the account that asked, not the one signed in once the conversion is done", async () => {
    setActivePinia(createPinia());
    uploadWithVariants.mockReset().mockResolvedValue("https://cdn/x.webp");
    toWebP.mockReset().mockImplementation(async () => {
      auth.user = { id: "u2" };
      return new File(["x"], "a.webp", { type: "image/webp" });
    });
    await useImageUpload("asset-images").upload(new File(["y"], "m.png"));
    expect(uploadWithVariants.mock.calls[0][0].userId).toBe("u1");
    auth.user = { id: "u1" };
  });
});
