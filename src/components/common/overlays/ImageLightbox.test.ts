import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ImageLightbox from "./ImageLightbox.vue";
import { forgetAiArtAnswers, useHideAiArt } from "@/composables/ai/useHideAiArt";

vi.mock("@/lib/storage", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/storage")>()),
  loadImageProvenance: vi.fn(async (key: { stem: string }) => (key.stem.endsWith("/ai") ? { model: "m", provider: "p" } : null)),
}));

const AI = "https://cdn.test/npc-portraits/u/ai.webp";
const DRAWN = "https://cdn.test/npc-portraits/u/drawn.webp";
const open = (src: string) => mount(ImageLightbox, { props: { src }, global: { stubs: { Teleport: true } } });

describe("ImageLightbox with Hide AI art", () => {
  beforeEach(() => {
    forgetAiArtAnswers();
    // Web Animations is absent in the test DOM; the enter flight is not what is under test.
    HTMLElement.prototype.animate = vi.fn();
  });
  afterEach(() => useHideAiArt().setHideAiArt(false));

  // Bug (#1178): the full-size viewer opened an AI picture the thumbnail beside it had hidden.
  it("does not open on an AI picture, and opens on one that is not", async () => {
    useHideAiArt().setHideAiArt(true);
    const hidden = open(AI);
    await flushPromises();
    expect(hidden.find("img").exists()).toBe(false);

    const shown = open(DRAWN);
    await flushPromises();
    expect(shown.find("img").attributes("src")).toBe(DRAWN);
  });

  // Bug (#1178): fail closed. The picture paints while its answer is still out.
  it("paints nothing while the answer is out", () => {
    useHideAiArt().setHideAiArt(true);
    expect(open(DRAWN).find("img").exists()).toBe(false);
  });
});
