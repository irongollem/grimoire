// @vitest-environment jsdom
import { enableAutoUnmount, mount } from "@vue/test-utils";
import { createMemoryHistory, createRouter } from "vue-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PrepGapsWidget from "./PrepGapsWidget.vue";

const h = await vi.hoisted(async () => {
  const { ref } = await import("vue");
  return {
    quests: ref<unknown[] | undefined>([]),
    summaries: ref<Record<string, unknown> | undefined>({}),
    failed: ref(false),
    questsFailed: ref(false),
  };
});
vi.mock("@/composables/quests/useQuests", () => ({
  useQuests: () => ({ data: h.quests, isLoading: { value: false }, isError: h.questsFailed }),
}));
vi.mock("@/composables/quests/useQuestFlow", () => ({
  useQuestBoardSummaries: () => ({ data: h.summaries, isLoading: { value: false }, isError: h.failed }),
}));

const quest = (id: string, status = "active") => ({ id, title: id, status });
const summary = (beats: number, over: Record<string, number> = {}) => ({
  beatSegments: Array.from({ length: beats }, () => "upcoming"),
  prepGapCount: 0,
  undispatchedLootCount: 0,
  ...over,
});

enableAutoUnmount(afterEach);

beforeEach(() => {
  h.quests.value = [];
  h.summaries.value = {};
  h.failed.value = false;
  h.questsFailed.value = false;
});

async function mountWidget() {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/:all(.*)*", component: { template: "<div />" } }] });
  await router.push("/dashboard");
  return mount(PrepGapsWidget, { global: { plugins: [router] } });
}

/** Each row as the quest's title and the reason beside it. */
async function rows() {
  return (await mountWidget()).findAll(".divide-y > a").map((a) => a.findAll("p").map((p) => p.text()));
}

describe("PrepGapsWidget", () => {
  it("misses a quest with no summary, or an empty one, or lets loot hide that it has no beats", async () => {
    h.quests.value = [quest("unsummarised"), quest("loot-only"), quest("ready")];
    h.summaries.value = { "loot-only": summary(0, { undispatchedLootCount: 2 }), ready: summary(3) };
    expect(await rows()).toEqual([
      ["unsummarised", "No beats yet"],
      ["loot-only", "No beats yet"],
    ]);
  });

  it("ranks a beat-less quest above real gaps or below undelivered loot", async () => {
    h.quests.value = [quest("loot"), quest("empty"), quest("gaps")];
    h.summaries.value = { loot: summary(1, { undispatchedLootCount: 5 }), gaps: summary(2, { prepGapCount: 2 }) };
    expect((await rows()).map(([title]) => title)).toEqual(["gaps", "empty", "loot"]);
  });

  it("calls every quest beat-less while the summaries are missing", async () => {
    h.quests.value = [quest("a")];
    h.summaries.value = undefined;
    expect(await rows()).toEqual([]);
  });

  it("claims nothing is missing after the summaries failed to load", async () => {
    h.quests.value = [quest("a")];
    h.summaries.value = undefined;
    h.failed.value = true;
    expect((await mountWidget()).text()).not.toContain("Nothing is missing");
  });

  it("claims nothing is missing after the quests failed to load", async () => {
    h.quests.value = undefined;
    h.questsFailed.value = true;
    const text = (await mountWidget()).text();
    expect(text).toContain("could not be loaded");
    expect(text).not.toContain("Nothing is missing");
  });

  it.each([
    ["quests", h.questsFailed],
    ["summaries", h.failed],
  ])("hides what is cached behind an error when the %s refetch fails", async (_read, failed) => {
    failed.value = true;
    const text = (await mountWidget()).text();
    expect(text).toContain("Nothing is missing");
    expect(text).not.toContain("could not be loaded");
  });

  it("lists a completed or failed quest that has no beats", async () => {
    h.quests.value = [quest("done", "completed"), quest("lost", "failed")];
    expect(await rows()).toEqual([]);
  });
});
