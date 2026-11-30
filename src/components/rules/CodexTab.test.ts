import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import CodexTab from "./CodexTab.vue";
import { useLowArt } from "@/composables/useLowArt";

const species = { id: "s1", name: "Aarakocra", image_url: "/bird.webp", focal_point: null, size: "Medium", description: "Bird folk", speed: { walk: 30 }, subraces: [] };
vi.mock("@/composables/rules/useSpecies", () => ({ useAllSpecies: () => ({ data: ref([species]) }) }));
vi.mock("@/composables/rules/useBackgrounds", () => ({
  backgroundSourceKey: () => "k",
  useBackgrounds: () => ({ data: ref([]) }),
  useBackgroundFeatures: () => ({ featureOf: () => null, originFeatOf: () => null }),
}));
vi.mock("@/composables/rules/useCustomClasses", () => ({
  useAllSystemClasses: () => ({ data: ref([]) }),
  useAllCustomClasses: () => ({ data: ref([]) }),
}));
vi.mock("@/composables/rules/useCustomSubclasses", () => ({ useAllCustomSubclasses: () => ({ data: ref([]) }) }));
vi.mock("@/composables/rules/useFeatures", () => ({ useAllFeatures: () => ({ data: ref([]) }) }));
// A species lists its traits by id; these tests are about the picture and the text beside them.
vi.mock("@/composables/features/useSpeciesGrants", () => ({
  useSpeciesTraits: () => ({ rowsById: ref(new Map()), rowsOf: () => [], isPending: ref(false) }),
}));
const deities = vi.hoisted(() => ({ rows: [] as { id: string; name: string; audience: string; audience_members: string[]; pantheon: null }[] }));
vi.mock("@/composables/deities/useDeities", () => ({ usePlayerDeities: () => ({ data: ref(deities.rows), isLoading: ref(false) }) }));
vi.mock("@/composables/library/useSourceTitles", () => ({ useSourceTitles: () => ({ labelFor: () => null }) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ linkedPartyMemberId: null }) }));

const stubs = {
  AppModal: { template: "<div><slot /></div>" },
  RichTextViewer: true,
  SegmentedControl: true,
  FocalImage: { props: ["src"], template: '<img :src="src" />' },
};

async function openSpecies() {
  const w = mount(CodexTab, { global: { stubs } });
  await w.findComponent({ name: "CodexCard" }).trigger("click");
  await flushPromises();
  return w;
}

describe("CodexTab low art (#1179)", () => {
  afterEach(() => {
    useLowArt().setLowArt(false);
  });

  it("draws the species picture in the card and the sheet normally", async () => {
    expect((await openSpecies()).findAll("img")).toHaveLength(2);
  });

  it("draws no species picture in the card or the opened sheet in low art, and the text stays", async () => {
    useLowArt().setLowArt(true);
    const w = await openSpecies();
    expect(w.find("img").exists()).toBe(false);
    expect(w.text()).toContain("Aarakocra");
    expect(w.text()).toContain("Bird folk");
  });
});

describe("CodexTab deities", () => {
  // Bug caught: the tab kept only deities whose own audience listed the signed-in account's seat. A DM at the AI table
  // has no seat of their own, so the server's answer for the character they play (a deity naming someone else, as a
  // shared one may) was thrown away and the Codex showed no deities at all.
  it("lists every deity the server returned, without testing the account's own seat", async () => {
    deities.rows = [
      { id: "g1", name: "Pelor", audience: "members", audience_members: [], pantheon: null },
      { id: "g2", name: "Moradin", audience: "nobody", audience_members: [], pantheon: null },
    ];
    const w = mount(CodexTab, { global: { stubs } });
    w.findComponent({ name: "SegmentedControl" }).vm.$emit("update:modelValue", "deities");
    await flushPromises();
    expect(w.text()).toContain("Pelor");
    expect(w.text()).toContain("Moradin");
  });
});
