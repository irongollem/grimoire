import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadPicture } from "./loadPicture";

/** A stand-in <img> that settles as soon as its src is set, the way the test decides. */
class FakeImage {
  static outcome: "load" | "error" = "load";
  static last: FakeImage | null = null;
  crossOrigin: string | null = null;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() {
    FakeImage.last = this;
  }
  set src(_url: string) {
    queueMicrotask(() => (FakeImage.outcome === "load" ? this.onload?.() : this.onerror?.()));
  }
}

describe("loadPicture", () => {
  const revoke = vi.fn();

  beforeEach(() => {
    FakeImage.outcome = "load";
    vi.stubGlobal("Image", FakeImage);
    vi.stubGlobal("URL", { createObjectURL: () => "blob:local", revokeObjectURL: revoke });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    revoke.mockReset();
  });

  it("asks for a URL with CORS, or a canvas fed the picture cannot be read back (mask, refine and print all read it)", async () => {
    await loadPicture("https://cdn.test/a.webp");
    expect(FakeImage.last?.crossOrigin).toBe("anonymous");
  });

  it("does not ask for a Blob with CORS, which a local object URL does not need", async () => {
    await loadPicture(new Blob(["x"]));
    expect(FakeImage.last?.crossOrigin).toBeNull();
  });

  it("frees a Blob's object URL once it has loaded, so repeated loads do not leak memory", async () => {
    await loadPicture(new Blob(["x"]));
    expect(revoke).toHaveBeenCalledWith("blob:local");
  });

  it("frees a Blob's object URL when it fails too, and rejects with words a person can read", async () => {
    FakeImage.outcome = "error";
    await expect(loadPicture(new Blob(["x"]))).rejects.toThrow("The picture could not be read.");
    expect(revoke).toHaveBeenCalledWith("blob:local");
  });
});
