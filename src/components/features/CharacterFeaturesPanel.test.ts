// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { mount } from "@vue/test-utils";
import type { GrantedFeature } from "@/rules/features/characterFeatures";
import CharacterFeaturesPanel from "./CharacterFeaturesPanel.vue";

vi.mock("@/composables/rules/useFeatures", () => ({ useFeaturesByIds: () => ({ data: ref([]) }), useOptionSetRows: () => ({ data: ref(undefined) }) }));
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

describe("CharacterFeaturesPanel owed choices (#1391)", () => {
  const styleChoice = { key: "fighting_style", label: "Fighting Style", pick: { kind: "option", set: "fighting_style" }, count: { kind: "per_grant", amount: 1 }, replace_on_level_up: false };
  const styleCard: GrantedFeature = {
    feature: feature("Fighting Style"), mechanics: { choices: [styleChoice] } as unknown as GrantedFeature["mechanics"],
    grant: { kind: "class", className: "Ranger", subclassName: null, classLevel: 4, levelsGained: [2] }, scalingValue: null,
  };
  const dueling: GrantedFeature = {
    feature: { ...feature("Dueling"), id: "option:fighting_style:dueling" }, mechanics: {},
    grant: { kind: "class", className: "Ranger", subclassName: null, classLevel: 4, levelsGained: [] }, scalingValue: null,
  };
  const AppModalStub = { props: ["open"], template: '<div v-if="open"><slot /></div>' };

  function mountOwed(over: { saveChoice?: (k: string, p: string[]) => Promise<void>; granted?: GrantedFeature[]; classChoices?: Record<string, unknown> }) {
    return mount(CharacterFeaturesPanel, {
      props: { granted: over.granted ?? [styleCard], pools: [], remaining: () => null, classChoices: over.classChoices ?? { feats: ["f"], subclass: "Beast Master" }, pending: false, error: null, ruleset: "2014", saveChoice: over.saveChoice },
      global: { stubs: { RichTextViewer: true, AppModal: AppModalStub } },
    });
  }

  // Bug caught: the character owed a style saw nothing, so had no way to make it.
  it("shows the gap on the card and saves the chosen style through the picker", async () => {
    const saveChoice = vi.fn().mockResolvedValue(undefined);
    const w = mountOwed({ saveChoice });
    expect(w.find("article").text()).toContain("Choose your Fighting Style");
    await w.findAll("button").find((b) => b.text() === "Choose")!.trigger("click");
    const save = () => w.findAll("button").find((b) => b.text() === "Save choice")!;
    expect(save().attributes("disabled")).toBeDefined();
    await w.findAll("button").find((b) => b.text().includes("Dueling"))!.trigger("click");
    await save().trigger("click");
    await vi.waitFor(() => expect(saveChoice).toHaveBeenCalledWith("fighting_style", ["dueling"]));
  });

  // Bug caught: after the pick the card still asked, or the pick did not show on it.
  it("once stored, the card shows the style and no gap", () => {
    const w = mountOwed({ granted: [styleCard, dueling], classChoices: { fighting_style: ["dueling"] } });
    expect(w.text()).not.toContain("Choose your");
    expect(w.find("article").text()).toContain("Dueling");
  });

  // Bug caught: a caretaker (no saveChoice) was handed a button that the server would refuse.
  it("shows the gap without a button when the viewer may not choose", () => {
    const w = mountOwed({});
    expect(w.text()).toContain("Choose your Fighting Style");
    expect(w.findAll("button").some((b) => b.text() === "Choose")).toBe(false);
  });
});

describe("CharacterFeaturesPanel species traits (#1305 wave 3)", () => {
  const uses = { key: "relentless_endurance", label: "Relentless Endurance", amount: { kind: "fixed", value: 1 }, recharge: "long", pool: false };
  const trait: GrantedFeature = {
    feature: feature("Relentless Endurance"), mechanics: { uses } as unknown as GrantedFeature["mechanics"],
    grant: { kind: "species", speciesName: "Half-Orc", subraceName: null }, scalingValue: null,
  };
  const subraceTrait: GrantedFeature = { feature: feature("Fleet of Foot"), mechanics: {}, grant: { kind: "subrace", speciesName: "Elf", subraceName: "Wood Elf" }, scalingValue: null };
  const pool = { key: "relentless_endurance", label: "Relentless Endurance", max: 1, recharge: "long" as const, shortRestRegain: null, pool: false, sources: ["Relentless Endurance"] };

  function mountTraits(granted: GrantedFeature[]) {
    return mount(CharacterFeaturesPanel, {
      props: { granted, pools: [pool], remaining: (key: string) => (key === "relentless_endurance" ? 1 : null), classChoices: {}, pending: false, error: null },
      global: { stubs: { RichTextViewer: true } },
    });
  }

  // Bug caught: a species trait with limited uses was a line of text with nothing to spend, because traits were drawn
  // by a plain list that never read their mechanics.
  it("shows a species trait as a card under its species, with its uses to spend", () => {
    const wrapper = mountTraits([classFeature, trait]);
    expect(wrapper.text()).toContain("Species traits");
    expect(wrapper.text()).toContain("Half-Orc");
    const card = wrapper.findAll("article").find((a) => a.text().includes("Relentless Endurance"));
    expect(card?.find('button[aria-label="Relentless Endurance: spend use 1"]').exists()).toBe(true);
  });

  it("puts a subrace's traits under the subrace, and no species heading when the character has no traits", () => {
    expect(mountTraits([subraceTrait]).text()).toContain("Subrace traits");
    expect(mountTraits([subraceTrait]).text()).toContain("Wood Elf");
    expect(mountTraits([classFeature]).text()).not.toContain("Species traits");
  });
});
