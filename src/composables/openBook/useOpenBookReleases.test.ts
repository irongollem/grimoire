import { mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));

import {
  RELEASE_LIST_COLUMNS,
  openBookPreviewKey,
  openBookReleasesKey,
  releaseSnapshotKey,
  useDeleteRelease,
  useSetReleasePdf,
} from "./useOpenBookReleases";
import { openBookKey } from "./useOpenBook";

function run<T>(use: () => T) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  let result!: T;
  const Host = defineComponent({
    setup() {
      result = use();
      return () => null;
    },
  });
  mount(Host, { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } });
  return { client, result: () => result };
}

// The doorbell invalidates by root, so a key under the wrong root never refreshes.
describe("open book query keys", () => {
  it("start with their registry roots, and a snapshot stays out of the list's own key", () => {
    expect(openBookKey("c")[0]).toBe("open-book");
    expect(openBookReleasesKey("c")[0]).toBe("open-book-releases");
    expect(releaseSnapshotKey("r")[0]).toBe("open-book-releases");
    expect(openBookPreviewKey("c")[0]).toBe("open-book");
    expect(releaseSnapshotKey("r")).not.toEqual(openBookReleasesKey("r"));
  });
});

describe("RELEASE_LIST_COLUMNS", () => {
  it("never reads the snapshot", () => {
    expect(RELEASE_LIST_COLUMNS).not.toMatch(/snapshot/);
    expect(RELEASE_LIST_COLUMNS).toMatch(/\bstats\b/);
  });
});

describe("release PDFs", () => {
  const OLD = "https://cdn/open-book-pdfs/u/c/r-old.pdf";
  const NEW = "https://cdn/open-book-pdfs/u/c/r-new.pdf";

  beforeEach(() => {
    fake.reset();
    fake.seed("open_book_releases", [
      { id: "r", campaign_id: "c", pdf_url: OLD },
      { id: "r", campaign_id: "other", pdf_url: "https://cdn/theirs.pdf" },
    ]);
  });

  const vars = { campaignId: "c", releaseId: "r", pdfUrl: NEW };
  const pdfOf = (campaign: string) => fake.rows("open_book_releases").find((r) => r.campaign_id === campaign)?.pdf_url;

  it("points the release at the new file and deletes nothing: the server releases the old one", async () => {
    const { result } = run(() => useSetReleasePdf());
    await result().mutateAsync(vars);
    expect(pdfOf("c")).toBe(NEW);
    expect(pdfOf("other")).toBe("https://cdn/theirs.pdf");
  });

  it("says so when the release is no longer in the book", async () => {
    const { result } = run(() => useSetReleasePdf());
    await expect(result().mutateAsync({ ...vars, releaseId: "gone" })).rejects.toThrow(/no longer in the book/);
    expect(pdfOf("c")).toBe(OLD);
  });

  it("throws the update error and keeps the recorded file", async () => {
    fake.failNext("open_book_releases", { message: "denied" });
    const { result } = run(() => useSetReleasePdf());
    await expect(result().mutateAsync(vars)).rejects.toMatchObject({ message: "denied" });
    expect(pdfOf("c")).toBe(OLD);
  });

  it("deletes only that campaign's row", async () => {
    const { result } = run(() => useDeleteRelease());
    await result().mutateAsync({ campaignId: "c", releaseId: "r" });
    expect(fake.rows("open_book_releases").map((r) => r.campaign_id)).toEqual(["other"]);
  });

  it("refuses the live release, which the database will not delete", async () => {
    // RLS refuses the live release silently: nothing matches, nothing is returned.
    const { result } = run(() => useDeleteRelease());
    await expect(result().mutateAsync({ campaignId: "c", releaseId: "live" })).rejects.toThrow(/live release/);
  });
});
