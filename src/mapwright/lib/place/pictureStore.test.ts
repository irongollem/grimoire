import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetKeptPictures, KEPT_PICTURES, keepPicture as keepWith, keptPicture, pictureTicket } from "@/mapwright/lib/place/pictureStore";

let entries: Map<string, Blob>;
const cache = {
  match: async (at: string) => (entries.has(at) ? { blob: async () => entries.get(at) } : undefined),
  put: async (at: string, response: Response) => void entries.set(at, await response.blob()),
  keys: async () => [...entries.keys()],
  delete: async (at: string) => entries.delete(at),
};

beforeEach(() => {
  entries = new Map();
  vi.stubGlobal("caches", { open: async () => cache });
  vi.stubGlobal("__BUILD_ID__", "a1");
});
afterEach(() => vi.unstubAllGlobals());

const picture = () => new Blob(["png"]);
const keepPicture = (key: string, png: Blob) => keepWith(key, png, pictureTicket());

describe("window pictures kept on the device", () => {
  it("gives a picture back for the same drawing only, and not to another build", async () => {
    // Bug: one window's picture shown for another, or an old generator's picture after a deploy.
    await keepPicture("window-a", picture());
    expect(await keptPicture("window-a")).not.toBeNull();
    expect(await keptPicture("window-b")).toBeNull();
    vi.stubGlobal("__BUILD_ID__", "b2");
    expect(await keptPicture("window-a")).toBeNull();
  });

  it("keeps nothing in a development build", async () => {
    // Bug: an edited generator still shows yesterday's picture.
    vi.stubGlobal("__BUILD_ID__", "dev");
    await keepPicture("window-a", picture());
    expect(entries.size).toBe(0);
  });

  it("lets the oldest go once it is full", async () => {
    // Bug: the device fills with pictures of every window ever looked at.
    for (let i = 0; i <= KEPT_PICTURES; i++) await keepPicture(`w${i}`, picture());
    expect(entries.size).toBe(KEPT_PICTURES);
    expect(await keptPicture("w0")).toBeNull();
  });

  it("does not keep a picture whose drawing began before a sign-out", async () => {
    // Bug: a map still drawing when the DM signs out is written back after the clear, for the next account to see.
    // The grown towns' own entries are townStore.test.ts's.
    const other = { match: async () => undefined, put: async () => {} };
    vi.stubGlobal("caches", { open: async (name: string) => (name === "grimoire-mapwright-windows" ? cache : other), delete: async () => true });
    const ticket = pictureTicket();
    await forgetKeptPictures();
    await keepWith("window-a", picture(), ticket);
    expect(entries.size).toBe(0);
    await keepPicture("window-b", picture());
    expect(entries.size).toBe(1);
  });

  it("is a miss, not an error, where the device refuses storage", async () => {
    // Bug: a private window with storage blocked shows an error instead of drawing the map.
    vi.stubGlobal("caches", { open: async () => Promise.reject(new Error("SecurityError")) });
    await expect(keepPicture("window-a", picture())).resolves.toBeUndefined();
    expect(await keptPicture("window-a")).toBeNull();
  });
});
