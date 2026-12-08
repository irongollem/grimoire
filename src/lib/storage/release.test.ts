import { describe, it, expect, vi, beforeEach } from "vitest";

const invoke = vi.fn();
vi.mock("@/lib/supabase", () => ({
  supabase: { functions: { invoke: (...args: unknown[]) => invoke(...args) } },
}));

import { releaseStoredFile, releaseStoredUrl, releaseStoredUrls, RELEASE_BATCH } from "./release";
import { IN_USE_CHUNK } from "@edge-shared/storage-release.ts";

const CDN = "https://cdn.dungeongrimoire.com";

beforeEach(() => {
  invoke.mockReset();
  invoke.mockResolvedValue({ data: { deleted: 1, in_use: [] }, error: null });
});

describe("releaseStoredFile", () => {
  it("asks the server with the bucket id, not the registry key", async () => {
    // Bug: sending "npcPortraits" makes the server refuse an unknown bucket, so nothing is ever deleted.
    await expect(releaseStoredFile("npcPortraits", "u1/abc.webp")).resolves.toBe("deleted");
    expect(invoke).toHaveBeenCalledWith("storage-release", { body: { bucket: "npc-portraits", paths: ["u1/abc.webp"] } });
  });

  it("reports a file still in use instead of deleted", async () => {
    // Bug: the picker drops a tile the server kept, so the picture vanishes from the list but not from storage.
    invoke.mockResolvedValue({ data: { deleted: 0, in_use: ["u1/abc.webp"] }, error: null });
    await expect(releaseStoredFile("npcPortraits", "u1/abc.webp")).resolves.toBe("in_use");
  });

  it("throws on a failure", async () => {
    // Bug: a swallowed 500 tells the picker the file is gone when it is not.
    invoke.mockResolvedValue({ data: null, error: new Error("status 500") });
    await expect(releaseStoredFile("npcPortraits", "u1/abc.webp")).rejects.toThrow("status 500");
  });
});

describe("releaseStoredUrls", () => {
  it("sends one request per bucket, never one per file", async () => {
    // Bug: each request scans the whole database, so a painting's chunks one by one cost a scan each.
    await releaseStoredUrls([
      `${CDN}/npc-portraits/u1/a.webp`,
      `${CDN}/npc-portraits/u1/b_w300.webp`,
      `${CDN}/sounds/u1/c.mp3`,
      "https://example.com/outside.png",
    ]);
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(invoke).toHaveBeenCalledWith("storage-release", { body: { bucket: "npc-portraits", paths: ["u1/a.webp", "u1/b_w300.webp"] } });
  });

  it("never sends more files than the server checks in one call", () => {
    // Bug: a bigger browser batch than the server's limit is refused whole, so nothing is ever released.
    expect(RELEASE_BATCH).toBeLessThanOrEqual(IN_USE_CHUNK);
  });

  it("splits a set larger than the server takes", async () => {
    // Bug: the server refuses more than one batch, so a big sweep would fail every time and never release anything.
    const urls = Array.from({ length: RELEASE_BATCH + 1 }, (_, i) => `${CDN}/npc-portraits/u1/${i}.webp`);
    await releaseStoredUrls(urls);
    expect(invoke).toHaveBeenCalledTimes(2);
  });
});

describe("releaseStoredUrl", () => {
  it("leaves a URL that is not one of our files alone", async () => {
    // Bug: an outside image embedded in rich text would be sent to the server as a path.
    await expect(releaseStoredUrl("https://example.com/picture.png")).resolves.toBeNull();
    expect(invoke).not.toHaveBeenCalled();
  });
});
