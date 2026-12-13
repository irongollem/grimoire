import { describe, expect, it, vi } from "vitest";
import { flushPromises, mount, RouterLinkStub } from "@vue/test-utils";
import { computed, ref } from "vue";
import LookupDetail from "./LookupDetail.vue";
import { sourceLabel } from "@/lib/library/sourceLabel";
import type { LookupSubject } from "@/lib/search/lookupSubject";

const ruleset = ref<"2014" | "2024">("2014");
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset }) }));
vi.mock("@/composables/library/useSourceTitles", () => ({
  useSourceTitles: () => ({
    labelFor: (s: string | null | undefined, t?: string | null) => sourceLabel(s, t, new Map([["srd-2014", "System Reference Document 5.1"]])),
  }),
}));
vi.mock("@/composables/spells/useSpellWithArt", () => ({
  useSpellWithArt: () => ({
    spell: computed(() => ({ name: "Hold Person", level: 2, school: "enchantment", ritual: false, source: "srd-2014", source_title: null })),
    isPending: ref(false),
    error: ref(null),
  }),
}));
// The other readers' data layers reach the database; no case here mounts them.
vi.mock("@/composables/monsters/useMonsters", () => ({ useMonsterWithArt: vi.fn() }));
vi.mock("@/composables/items/useItems", () => ({ useResolvedItem: vi.fn() }));
vi.mock("@/composables/npcs/useNpcs", () => {
  const preview = { name: "Johnny Reed", disguise_name: "Old Tam", disguise_portrait_url: null, is_revealed: false, stat_block: null };
  return { useNpcOpening: () => ({ npc: ref(null), preview: ref(preview), isLoading: ref(false), failed: ref(false) }) };
});
vi.mock("@/composables/useLowArt", () => ({ useLowArt: () => ({ lowArt: ref(true) }) }));
vi.mock("@/components/common/media/PortraitOnRequest.vue", () => ({ default: { template: "<i />" } }));
vi.mock("@/components/npcs/NpcLoreSections.vue", () => ({ default: { template: "<i />" } }));
vi.mock("@/components/spells/SpellSheet.vue", () => ({ __esModule: true, default: { template: "<div />" } }));

async function read(subject: LookupSubject) {
  const wrapper = mount(LookupDetail, { props: { subject }, global: { stubs: { RouterLink: RouterLinkStub } } });
  await flushPromises();
  return wrapper;
}
const openPage = (wrapper: Awaited<ReturnType<typeof read>>) =>
  wrapper.findAllComponents(RouterLinkStub).find((link) => link.text() === "Open page");

describe("LookupDetail", () => {
  // Bug: the condition read with a fixed edition, so a 2024 table is told the 2014 rule.
  it("gives a condition's text in the edition the table plays", async () => {
    ruleset.value = "2014";
    const wrapper = await read({ kind: "condition", name: "Grappled" });
    const old = wrapper.text();
    ruleset.value = "2024";
    await flushPromises();
    expect(wrapper.text()).not.toBe(old);
    expect(wrapper.text()).toContain("Attacks Affected");
  });

  // Bug: a button to a page that does not exist (`/undefined`) on a condition.
  it("offers no page for a condition", async () => {
    const wrapper = await read({ kind: "condition", name: "Prone" });
    expect(wrapper.text()).not.toContain("Open page");
  });

  // Bug: the raw source slug printed where the book's name belongs.
  it("names a spell's book by its title", async () => {
    const wrapper = await read({ kind: "spell", id: "srd_hold_person" });
    expect(wrapper.text()).toContain("System Reference Document 5.1");
    expect(wrapper.text()).not.toContain("srd-2014");
  });

  // Bug: a kind with no reader renders nothing, or a card with no way to its page.
  it("shows a quest as its search line with a link to its page, and says when that is followed", async () => {
    const wrapper = await read({ kind: "quest", id: "q1", name: "The Missing Miller", detail: "Active" });
    expect(wrapper.text()).toContain("The Missing Miller");
    expect(wrapper.text()).toContain("Active");
    const link = openPage(wrapper);
    expect(link?.props("to")).toBe("/quests/q1");
    await link?.trigger("click");
    expect(wrapper.emitted("navigate")).toHaveLength(1);
  });

  // Bug: a disguised NPC read by their cover alone, so the DM cannot tell who they have opened.
  it("names a disguised NPC and the cover they wear", async () => {
    const wrapper = await read({ kind: "npc", id: "n1" });
    expect(wrapper.text()).toContain("Johnny Reed");
    expect(wrapper.text()).toContain("Disguised as Old Tam");
  });
});
