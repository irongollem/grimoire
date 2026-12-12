import { beforeEach, describe, expect, it, vi } from "vitest";

const release = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase", () => ({ getCurrentUser: () => ({ id: "u1" }) }));
vi.mock("@/lib/storage", async (orig) => ({ ...(await orig<typeof import("@/lib/storage")>()), releaseStoredUrls: release }));

import { clearSweepMarks, markForSweep, markSheetForSweep, sweepIlluminatorFiles } from "@/illuminator/public/lib/sweep";

const asset = (path: string) => `https://x.supabase.co/storage/v1/object/public/asset-images/${path}`;
const bake = asset("u1/ill-bake.webp");
const mask = asset("u1/ill-mask-1.webp");
const original = asset("u1/rte-170.webp");
const theirs = asset("u2/ill-bake.webp");

/** Every URL the sweep has offered, across calls. */
const offered = () => release.mock.calls.flatMap(([urls]) => urls as string[]);

beforeEach(() => {
  release.mockReset().mockResolvedValue(undefined);
  clearSweepMarks();
});

describe("the Illuminator sweep", () => {
  // Fails on: a file another chapter or page still uses being deleted because one save stopped using it. The
  // browser never decides that; it offers every candidate and the server keeps the ones a row still names.
  it("offers every marked file to the server", async () => {
    markForSweep(bake, mask);
    await sweepIlluminatorFiles();
    expect(offered().sort()).toEqual([bake, mask].sort());
  });

  // Fails on: a painting's chunk files sent one request each, and each request is a scan of the whole database.
  it("offers a big painting in one request", async () => {
    markForSweep(...Array.from({ length: 40 }, (_, n) => asset(`u1/ill-paint-${n}.webp`)));
    await sweepIlluminatorFiles();
    expect(release).toHaveBeenCalledTimes(1);
    expect(offered()).toHaveLength(40);
  });

  // Fails on: an offered file staying marked, so every later sweep asks again.
  it("forgets a file once it has been offered", async () => {
    markForSweep(bake);
    await sweepIlluminatorFiles();
    await sweepIlluminatorFiles();
    expect(release).toHaveBeenCalledTimes(1);
  });

  // Fails on: an original, or someone else's file, entering the sweep.
  it("never marks an original or another author's file", async () => {
    markForSweep(original, theirs, null, undefined, "https://cdn/x.webp");
    await sweepIlluminatorFiles();
    expect(release).not.toHaveBeenCalled();
  });

  it("offers the author's own blank sheet and nothing else that is not an Illuminator file", async () => {
    const sheet = asset("u1/sheet-1.webp");
    markSheetForSweep(sheet);
    markSheetForSweep(original);
    await sweepIlluminatorFiles();
    expect(offered()).toEqual([sheet]);
  });

  // Fails on: a failed release dropping the marks, so the files leak for good.
  it("throws and keeps the marks when a release fails", async () => {
    release.mockRejectedValueOnce(new Error("boom"));
    markForSweep(bake);
    await expect(sweepIlluminatorFiles()).rejects.toThrow("boom");
    await sweepIlluminatorFiles();
    expect(release).toHaveBeenLastCalledWith([bake]);
  });

  it("asks nothing when nothing is marked", async () => {
    await sweepIlluminatorFiles();
    expect(release).not.toHaveBeenCalled();
  });
});
