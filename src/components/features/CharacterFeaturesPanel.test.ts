// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { mount } from "@vue/test-utils";
import type { GrantedFeature } from "@/rules/features/characterFeatures";
import CharacterFeaturesPanel from "./CharacterFeaturesPanel.vue";

vi.mock("@/composables/rules/useFeatures", () => ({ useFeaturesByIds: () => ({ data: ref([]) }) }));
vi.mock("@/composables/spells/useSpellsByIds", () => ({ useSpellsByIds: () => ({ data: ref(new Map()) }) }));

const feature = (name: string) => ({ id: name, name, description: null, mechanics: {} }) as unknown as GrantedFeature["feature"];
const given: GrantedFeature = { feature: feature("Tortle Shell"), mechanics: {}, grant: { kind: "granted", atLevel: null }, scalingValue: null };
const classFeature: GrantedFeature = { feature: feature("Second Wind"), mechanics: {}, grant: { kind: "class", className: "Fighter", subclassName: null, classLevel: 3, levelsGained: [1] }, scalingValue: null };

function mountIt(granted: GrantedFeature[], classChoices: Record<string, unknown> = {}) {
  return mount(CharacterFeaturesPanel, {
    props: { granted, pools: [], remaining: () => null, classChoices, pending: false, error: null },
    global: { stubs: { RichTextViewer: true } },
  });
}

describe("CharacterFeaturesPanel extra features", () => {
  // Bug caught: a feature given to the character listed under no heading at all (it is no class's and no feat).
  it("lists what was given to the character under Extra features, apart from the class", () => {
    const text = mountIt([classFeature, given]).text();
    expect(text).toContain("Extra features");
    expect(text).toContain("Tortle Shell");
    expect(text).toContain("Fighter 3");
  });

  it("shows no Extra features heading when nothing was given", () => {
    expect(mountIt([classFeature]).text()).not.toContain("Extra features");
  });
});

describe("CharacterFeaturesPanel fighting style (#1391)", () => {
  const styleChoice = { key: "fighting_style", label: "Fighting Style", pick: { kind: "option", set: "fighting_style" }, count: { kind: "per_grant", amount: 1 }, replace_on_level_up: false };
  const styleCard: GrantedFeature = {
    feature: feature("Fighting Style"), mechanics: { choices: [styleChoice] } as unknown as GrantedFeature["mechanics"],
    grant: { kind: "class", className: "Ranger", subclassName: null, classLevel: 4, levelsGained: [2] }, scalingValue: null,
  };
  const picked: GrantedFeature = {
    feature: { ...feature("Dueling"), id: "option:fighting_style:dueling" }, mechanics: {},
    grant: { kind: "class", className: "Ranger", subclassName: null, classLevel: 4, levelsGained: [] }, scalingValue: null,
  };

  // Bug caught: the Fighting Style card read as unpicked after Dueling was chosen, because the pick sat on a separate card with no level.
  it("shows the picked style on the Fighting Style card once, not as a second card", () => {
    const cards = mountIt([styleCard, picked], { fighting_style: ["dueling"] }).findAll("article");
    expect(cards).toHaveLength(1);
    expect(cards[0]!.text()).toContain("Level 2");
    expect(cards[0]!.text()).toContain("Dueling");
  });

  it("still lists the style's own card when the class has no Fighting Style card", () => {
    expect(mountIt([picked], { fighting_style: ["dueling"] }).text()).toContain("Dueling");
  });
});
