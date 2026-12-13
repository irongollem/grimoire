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
vi.mock("@/composables/party/useActiveParty", () => ({
  useActiveParty: () => ({
    data: ref([
      { id: "pm0", name: "Brom", conditions: [], level: 2 },
      { id: "pm1", name: "Sela", conditions: [{ name: "Prone" }, { name: "Soggy" }], level: 5 },
    ]),
    isError: ref(false),
  }),
}));
vi.mock("@/composables/party/useMemberVitals", () => ({
  useMemberVitals: () => ({
    wildshape: ref(null),
    armorClass: ref(17),
    speed: ref({ walk: "30 ft.", others: null, tip: "" }),
    passivePerception: ref(14),
    hp: ref({ current: 21, max: 38, temp: 0, tip: "" }),
  }),
}));
vi.mock("@/composables/rules/useSpecies", () => ({ useSpecies: () => ({ data: ref({ name: "Elf" }) }) }));
vi.mock("@/composables/party/useCharacterClasses", () => ({ useCharacterClasses: () => ({ data: ref([]) }) }));
vi.mock("@/composables/party/useFormPortraits", () => ({ useFormPortraits: () => () => ({ src: null }) }));
vi.mock("@/stores/ui/lookup", () => ({ useLookupUiStore: () => ({ show: vi.fn() }) }));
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

  // Bug: a hero gets the "Open page" card, another hero's numbers, or a dead peek on a condition with no rules text.
  it("reads the hero asked for, and offers a rule only for a condition that has one", async () => {
    const wrapper = await read({ kind: "party_member", id: "pm1" });
    await vi.dynamicImportSettled();
    await flushPromises();
    expect(wrapper.find("h2").text()).toBe("Sela");
    expect(wrapper.text()).toContain("21 / 38");
    const conditions = wrapper.find('[data-testid="lookup-conditions"]');
    expect(conditions.findAll("button").map((b) => b.text())).toEqual(["Prone"]);
    expect(conditions.text()).toContain("Soggy");
  });

  // Bug: a fallen or retired hero found by search is a dead end, or reads as somebody else.
  it("says a hero is not at the table and still offers their page", async () => {
    const wrapper = await read({ kind: "party_member", id: "gone", name: "Old Ash" });
    expect(wrapper.text()).toContain("not in the active party");
    expect(openPage(wrapper)?.props("to")).toBe("/party/gone");
  });

  // Bug: a disguised NPC read by their cover alone, so the DM cannot tell who they have opened.
  it("names a disguised NPC and the cover they wear", async () => {
    const wrapper = await read({ kind: "npc", id: "n1" });
    expect(wrapper.text()).toContain("Johnny Reed");
    expect(wrapper.text()).toContain("Disguised as Old Tam");
  });
});
