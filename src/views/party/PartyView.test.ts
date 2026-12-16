import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { computed, ref } from "vue";
import { afterEach, describe, expect, it, vi } from "vitest";
import PartyView from "./PartyView.vue";
import ListLayoutToggle from "@/components/common/list/ListLayoutToggle.vue";
import { useAppUiStore } from "@/stores/ui/app";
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
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ canGenerate: true }) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ isDM: false }) }));
vi.mock("@/composables/rules/useOptionalRules", () => ({ useIsRuleEnabled: () => computed(() => false) }));

const mountView = (pinia = createPinia()) =>
  mount(PartyView, {
    global: {
      plugins: [pinia],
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

describe("PartyView layout", () => {
  const shown = (w: ReturnType<typeof mountView>) => w.findComponent({ name: "PartyTracker" }).props("layout");
  async function choose(w: ReturnType<typeof mountView>, layout: "rows" | "grid") {
    w.findComponent(ListLayoutToggle).vm.$emit("update:modelValue", layout);
    await flushPromises();
  }

  // #1437: cards to prepare, one row per hero at the table. Runs first, while nothing is stored.
  it("opens on cards for prep and on rows once a session runs", async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const w = mountView(pinia);
    expect(shown(w)).toBe("grid");
    useAppUiStore().sessionRunning = true;
    await flushPromises();
    expect(shown(w)).toBe("rows");
  });

  // Bug: one shared key, so switching layout during a session overwrites what the DM chose for prep.
  it("keeps the prep choice and the session choice apart", async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const w = mountView(pinia);
    await choose(w, "rows");
    useAppUiStore().sessionRunning = true;
    await choose(w, "grid");
    expect(shown(w)).toBe("grid");
    useAppUiStore().sessionRunning = false;
    await flushPromises();
    expect(shown(w)).toBe("rows");
  });
});
