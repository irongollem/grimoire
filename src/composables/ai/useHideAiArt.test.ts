import { flushPromises } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computed } from "vue";
import type { AiProvenance } from "@edge-shared/provenance/types.ts";

const mocks = vi.hoisted(() => ({
  records: new Map<string, unknown>(),
  asked: [] as string[],
  fail: false,
}));

// The URL-to-key parser is the real one: a size variant answering for its original is part of
// what the gate relies on. Only the registry read is replaced.
vi.mock("@/lib/storage", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/storage")>()),
  loadImageProvenance: vi.fn(async (key: { bucket: string; stem: string }) => {
    mocks.asked.push(`${key.bucket}/${key.stem}`);
    if (mocks.fail) throw new Error("registry unavailable");
    return (mocks.records.get(`${key.bucket}/${key.stem}`) ?? null) as AiProvenance | null;
  }),
}));
vi.mock("@/lib/observability/sentry", () => ({ reportHandledError: vi.fn() }));

import { forgetAiArtAnswers, useHideAiArt } from "./useHideAiArt";
import { reportHandledError } from "@/lib/observability/sentry";

const AI = "https://cdn.test/npc-portraits/u/ai.webp";
const HUMAN = "https://cdn.test/npc-portraits/u/drawn.webp";
const record = { model: "gpt-image-2", provider: "openai", edited: true } as unknown as AiProvenance;

describe("useHideAiArt", () => {
  const { setHideAiArt, artState } = useHideAiArt();

  beforeEach(() => {
    forgetAiArtAnswers();
    mocks.records.clear();
    mocks.records.set("npc-portraits/u/ai", record);
    mocks.asked.length = 0;
    mocks.fail = false;
  });
  afterEach(() => setHideAiArt(false));

  // Bug: a viewer who never turned the switch on pays a lookup per picture, or waits for one.
  it("shows every picture and asks nothing with the switch off", async () => {
    expect(artState(AI)).toBe("show");
    await flushPromises();
    expect(mocks.asked).toHaveLength(0);
  });

  // #1178 decision 2: fail closed. Bug: the art paints for a frame before its answer lands.
  it("holds a stored picture back until its answer is in, then hides AI art and shows the rest", async () => {
    setHideAiArt(true);
    expect(artState(AI)).toBe("wait");
    expect(artState(HUMAN)).toBe("wait");
    await flushPromises();
    expect(artState(AI)).toBe("hide");
    expect(artState(HUMAN)).toBe("show");
  });

  // A record marked `edited` is still AI-made (the provenance doc: a human edit never unmarks it).
  // Bug: the `_w400` variant a card paints is keyed apart from its original and never hidden.
  it("hides a size variant of an AI picture, asking once for both", async () => {
    setHideAiArt(true);
    artState(AI);
    artState("https://cdn.test/npc-portraits/u/ai_w400.webp");
    await flushPromises();
    expect(artState("https://cdn.test/npc-portraits/u/ai_w400.webp")).toBe("hide");
    expect(mocks.asked).toEqual(["npc-portraits/u/ai"]);
  });

  // Bug: a bundled asset or an upload preview waits forever on a lookup that can never answer.
  it.each(["/assets/placeholders/npc.webp", "blob:http://x/1", "https://elsewhere.test/a.webp"])(
    "shows %s at once, which has no record to find",
    (url) => {
      setHideAiArt(true);
      expect(artState(url)).toBe("show");
    },
  );

  // Bug: a failed lookup reads as "not AI" and paints the art.
  it("keeps a picture hidden when its lookup fails, and reports it", async () => {
    mocks.fail = true;
    setHideAiArt(true);
    artState(AI);
    await flushPromises();
    expect(artState(AI)).toBe("wait");
    expect(reportHandledError).toHaveBeenCalled();
  });

  // Bug: a raw <img> site paints the URL while its answer is out, or never gets a human picture back.
  it("gives the URL to paint only once it is known not to be AI", async () => {
    const { shownArt } = useHideAiArt();
    setHideAiArt(true);
    expect([shownArt(AI), shownArt(HUMAN)]).toEqual([null, null]);
    await flushPromises();
    expect([shownArt(AI), shownArt(HUMAN)]).toEqual([null, HUMAN]);
  });

  // Bug: a computed that asked never hears the answer, so the picture stays blank until a reload.
  it("updates a computed that asked, when the answer lands", async () => {
    setHideAiArt(true);
    const state = computed(() => artState(HUMAN));
    expect(state.value).toBe("wait");
    await flushPromises();
    expect(state.value).toBe("show");
  });
});
