import { flushPromises, mount } from "@vue/test-utils";
import { computed, ref } from "vue";
import { afterEach, describe, expect, it, vi } from "vitest";
import PartyView from "./PartyView.vue";
import { useLowArt } from "@/composables/useLowArt";
import { forgetAiArtAnswers, useHideAiArt } from "@/composables/ai/useHideAiArt";

vi.mock("@/lib/storage", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/storage")>()),
  loadImageProvenance: vi.fn(async (key: { stem: string }) => (key.stem.endsWith("/ai") ? { model: "m", provider: "p" } : null)),
}));

const state = vi.hoisted(() => ({ url: null as string | null }));

vi.mock("@/composables/party/useGroupPortrait", () => ({
  useGroupPortrait: () => ({
    groupPortraitUrl: computed(() => state.url),
    partyMembers: ref([{ id: "m1" }]),
    uploadGroupPortrait: vi.fn(),
    generating: ref(false),
    error: ref(""),
    groupPortraitCost: ref(1),
    generateGroupPortrait: vi.fn(),
  }),
}));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ isAiEnabled: true }) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ isDM: false }) }));
vi.mock("@/composables/rules/useOptionalRules", () => ({ useIsRuleEnabled: () => computed(() => false) }));

const mountView = () =>
  mount(PartyView, {
    global: {
      stubs: {
        PageHeader: { template: "<div><slot name='actions' /><slot /></div>" },
        PartyTracker: true,
        PartyDeedsPanel: true,
        LevelMilestonesPanel: true,
        CharacterApprovalQueue: true,
        NewcomerGapsNotice: true,
        ManualHelpLink: true,
        GenerationCostBadge: true,
        AiImageBadge: true,
        AppButton: { props: ["label"], template: "<button>{{ label }}<slot /></button>" },
      },
    },
  });

describe("PartyView group portrait", () => {
  afterEach(() => {
    useLowArt().setLowArt(false);
    state.url = null;
  });

  // Bug: the group portrait is still drawn (and downloaded) in low art.
  it("replaces the group portrait with a Group portrait button in low art", () => {
    useLowArt().setLowArt(true);
    state.url = "/group.webp";
    const w = mountView();
    expect(w.find("img").exists()).toBe(false);
    expect(w.text()).toContain("Group portrait");
  });

  // Bug: low art hid the whole section, taking Upload and Generate away with the picture.
  it("keeps Upload and Generate in low art when there is no group portrait, without the empty-picture card text", () => {
    useLowArt().setLowArt(true);
    const w = mountView();
    expect(w.text()).toContain("Group Portrait");
    expect(w.text()).toContain("Upload");
    expect(w.text()).toContain("Generate");
    expect(w.text()).not.toContain("No group portrait yet");
  });

  it("draws the picture when low art is off", () => {
    state.url = "/group.webp";
    expect(mountView().find("img").attributes("src")).toBe("/group.webp");
  });

  // Bug (#1178): an AI group portrait still painted for a viewer who hides AI art, or its frame left behind.
  it("collapses an AI group portrait when AI art is hidden, and keeps one that is not", async () => {
    forgetAiArtAnswers();
    useHideAiArt().setHideAiArt(true);
    try {
      state.url = "https://cdn.test/npc-portraits/u/ai.webp";
      const hidden = mountView();
      await flushPromises();
      expect(hidden.find("img").exists()).toBe(false);
      expect(hidden.text()).not.toContain("No group portrait yet");
      expect(hidden.text()).toContain("Upload");

      state.url = "https://cdn.test/npc-portraits/u/drawn.webp";
      const shown = mountView();
      await flushPromises();
      expect(shown.find("img").attributes("src")).toBe(state.url);
    } finally {
      useHideAiArt().setHideAiArt(false);
    }
  });
});
