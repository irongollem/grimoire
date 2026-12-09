import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref } from "vue";
import { useHideAiPictures } from "./useHideAiPictures";
import { forgetAiArtAnswers, useHideAiArt } from "./useHideAiArt";

vi.mock("@/lib/storage", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/storage")>()),
  loadImageProvenance: vi.fn(async (key: { stem: string }) => (key.stem.endsWith("/ai") ? { model: "m", provider: "p" } : null)),
}));

const AI = "https://cdn.test/npc-portraits/u/ai.webp";
const DRAWN = "https://cdn.test/npc-portraits/u/drawn.webp";

/** A page with an inline picture, a wrapped one (its wrapper is the block) and a baked one whose original is AI. */
const Page = defineComponent({
  setup() {
    const root = ref<HTMLElement | null>(null);
    useHideAiPictures(() => root.value, { wrapper: ".sc-img-wrap" });
    return () =>
      h("div", { ref: root }, [
        h("img", { id: "ai", src: AI }),
        h("img", { id: "drawn", src: DRAWN }),
        h("div", { id: "wrap", class: "sc-img-wrap" }, [h("img", { id: "wrapped", src: AI })]),
        h("img", { id: "baked", src: DRAWN, "data-original": AI }),
      ]);
  },
});

const hidden = (w: ReturnType<typeof mount>, id: string) => getComputedStyle(w.find(`#${id}`).element).display === "none";

describe("useHideAiPictures", () => {
  beforeEach(() => forgetAiArtAnswers());
  afterEach(() => useHideAiArt().setHideAiArt(false));

  // Bug (#1178): an AI picture in an editor or on a Scriptorium page still painted for a viewer who hides AI art.
  it("collapses AI pictures, their wrapper and baked copies, and leaves the rest", async () => {
    useHideAiArt().setHideAiArt(true);
    const w = mount(Page, { attachTo: document.body });
    await flushPromises();
    expect(hidden(w, "ai")).toBe(true);
    expect(hidden(w, "wrap")).toBe(true);
    expect(hidden(w, "baked")).toBe(true);
    expect(hidden(w, "drawn")).toBe(false);
    w.unmount();
  });

  // Bug (#1178): fail closed, and the pictures coming back when the switch goes off.
  it("holds every picture back until its answer is in, and restores them when the switch is off", async () => {
    useHideAiArt().setHideAiArt(true);
    const w = mount(Page, { attachTo: document.body });
    expect(hidden(w, "drawn")).toBe(true);
    await flushPromises();
    expect(hidden(w, "drawn")).toBe(false);
    useHideAiArt().setHideAiArt(false);
    await flushPromises();
    expect(hidden(w, "ai")).toBe(false);
    w.unmount();
  });
});
