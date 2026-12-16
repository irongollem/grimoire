import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import AdvisorEncounterDifficultyCard from "./AdvisorEncounterDifficultyCard.vue";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import { useAskFormFillStore } from "@/stores/ui/askFormFill";

const mocks = vi.hoisted(() => ({ members: undefined as unknown, classes: undefined as unknown }));
vi.mock("@/composables/party/useActiveParty", () => ({ useActiveParty: () => ({ data: mocks.members }) }));
vi.mock("@/composables/party/useCharacterClasses", () => ({ useAllCampaignCharacterClasses: () => ({ data: mocks.classes }) }));
vi.mock("@/composables/monsters/useMonsterIndex", () => ({
  useMonsterIndex: () => ({
    data: ref([
      { id: "gob", name: "Goblin", challenge_rating: "1/4" },
      { id: "orc", name: "Orc", challenge_rating: "1/2" },
    ]),
  }),
}));

let pinia = createPinia();
const item = (target: string | null) => ({ kind: "advisor" as const, id: 1, advisor: "encounter-difficulty" as const, target });
const hero = (id: string) => ({ id, name: `Hero ${id}` });
const level3 = (id: string) => ({ party_member_id: id, levels: 3 });

function mountCard(target: string | null = null) {
  return mount(AdvisorEncounterDifficultyCard, { props: { item: item(target) }, global: { plugins: [pinia] } });
}
const headline = (w: ReturnType<typeof mountCard>) => w.get('[data-testid="ask-advisor-headline"]').text();

describe("AdvisorEncounterDifficultyCard", () => {
  beforeEach(() => {
    pinia = createPinia();
    setActivePinia(pinia);
    mocks.members = ref(["a", "b", "c", "d"].map(hero));
    mocks.classes = ref(["a", "b", "c", "d"].map(level3));
  });

  // Bug caught: the card's own sum drifting from calculateDifficulty. 4 level-3 heroes vs 3 goblins: 150 x2 = 300, Easy.
  it("starts from the party's levels and judges added creatures like calculateDifficulty", async () => {
    const w = mountCard();
    expect(headline(w)).toBe("Add a creature");
    w.findComponent(EntityCombobox).vm.$emit("update:modelValue", "gob");
    await flushPromises();
    for (let i = 0; i < 2; i++) await w.get('[aria-label="One more Goblin"]').trigger("click");
    expect(headline(w)).toBe("Easy");
    expect(w.text()).toContain("300 adjusted XP");
    expect(w.get('[data-testid="advisor-xp-bar"]').attributes("aria-label")).toContain("300 adjusted XP");
  });

  // Bug caught: editing a hero's level on the card not reaching the answer. 4 level-1 heroes vs 3 goblins is Hard.
  it("changing a hero's level changes the word", async () => {
    const w = mountCard();
    w.findComponent(EntityCombobox).vm.$emit("update:modelValue", "gob");
    await flushPromises();
    for (let i = 0; i < 2; i++) await w.get('[aria-label="One more Goblin"]').trigger("click");
    for (const select of w.findAll("select")) await select.setValue("1");
    expect(headline(w)).toBe("Hard");
  });

  // Bug caught: removing a hero leaving the party's thresholds unchanged.
  it("removing a hero and adding one change the party", async () => {
    const w = mountCard();
    w.findComponent(EntityCombobox).vm.$emit("update:modelValue", "gob");
    await flushPromises();
    await w.get('[aria-label="Remove Hero a"]').trigger("click");
    expect(w.findAll('[data-testid="advisor-hero"]')).toHaveLength(3);
    await w.get('[data-testid="advisor-add-hero"]').trigger("click");
    expect(w.findAll('[data-testid="advisor-hero"]')).toHaveLength(4);
  });

  // Bug caught: a count stepper that goes to zero or below, leaving a row that counts nothing.
  it("never steps a creature below one, and a remove button takes the row away", async () => {
    const w = mountCard();
    w.findComponent(EntityCombobox).vm.$emit("update:modelValue", "orc");
    await flushPromises();
    await w.get('[aria-label="One fewer Orc"]').trigger("click");
    expect(w.get('[data-testid="advisor-creature-count"]').text()).toBe("1");
    await w.get('[aria-label="Remove Orc"]').trigger("click");
    expect(w.findAll('[data-testid="advisor-creature"]')).toHaveLength(0);
  });

  // Bug caught: Apply drawn on a read-only card, or a form's creatures not reaching the card.
  it("starts from the encounter's creatures when opened from it, and draws no Apply", () => {
    const token = useAskFormFillStore().register("advisor_encounter_difficulty", {
      context: () => ({ creatures: [{ id: "gob", name: "Goblin", cr: "1/4", count: 3 }] }),
      apply: () => {},
    });
    const w = mountCard(token);
    expect(w.get('[data-testid="advisor-creature-count"]').text()).toBe("3");
    expect(headline(w)).toBe("Easy");
    expect(w.find('[data-testid="ask-advisor-apply"]').exists()).toBe(false);
  });

  // Bug caught: heroes invented before the party has loaded.
  it("draws no heroes until the party has loaded", async () => {
    mocks.members = ref(undefined);
    expect(mountCard().findAll('[data-testid="advisor-hero"]')).toHaveLength(0);
  });

  // Bug caught: two rows of one monster gave a duplicate :key, and Remove / the count acted on the first match of two.
  it("merges duplicate creatures from the encounter into one row, and removes exactly that creature", async () => {
    const token = useAskFormFillStore().register("advisor_encounter_difficulty", {
      context: () => ({
        creatures: [
          { id: "gob", name: "Goblin", cr: "0.25", count: 2 },
          { id: "gob", name: "Goblin Archer", cr: "0.25", count: 1 },
          { id: "orc", name: "Orc", cr: "1/2", count: 1 },
        ],
      }),
      apply: () => {},
    });
    const w = mountCard(token);
    const rows = w.findAll('[data-testid="advisor-creature"]');
    expect(rows).toHaveLength(2);
    expect(rows[0].text()).toContain("CR 1/4 · 50 XP each");
    expect(rows[0].find('[data-testid="advisor-creature-count"]').text()).toBe("3");
    await w.get('[aria-label="Remove Goblin"]').trigger("click");
    expect(w.findAll('[data-testid="advisor-creature"]')).toHaveLength(1);
    expect(w.text()).toContain("Orc");
  });

  // Bug caught: a monster not in the index showed "CR 0 / 0 XP" and counted; it must read unknown and add nothing.
  it("marks a creature with no CR as not counted", () => {
    const token = useAskFormFillStore().register("advisor_encounter_difficulty", {
      context: () => ({ creatures: [{ id: "x", name: "Mystery", cr: null, count: 1 }] }),
      apply: () => {},
    });
    const w = mountCard(token);
    expect(w.get('[data-testid="advisor-creature"]').text()).toContain("CR unknown · not counted");
    expect(headline(w)).toBe("CR unknown");
  });
});
