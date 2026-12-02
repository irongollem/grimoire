import { describe, it, expect, vi } from "vitest";
import { mount } from "@vue/test-utils";
import CharacterFeatureCard from "@/components/features/CharacterFeatureCard.vue";
import type { PassiveEffect } from "@/systems/dnd5e/engine/effects.types";
import type { GrantedFeature, ResourcePool } from "@/rules/features/characterFeatures";
import type { ClassFeature } from "@/types/feature.types";
import type { FeatureMechanics } from "@/rules/features/mechanics.types";

function feature(name: string, mechanics: FeatureMechanics, description: string | null = null): ClassFeature {
  return {
    id: `id-${name}`, user_id: null, campaign_id: null, name, description,
    repeatable: false, ability_increase: null, mechanics, source: null, prerequisite: null,
    tags: [], open5e_import: false, created_at: "", updated_at: "",
  } as unknown as ClassFeature;
}

function classGrant(levelsGained: number[]): GrantedFeature["grant"] {
  return { kind: "class", className: "Monk", subclassName: null, classLevel: 8, levelsGained };
}

const kiPool: ResourcePool = {
  key: "ki", label: "Ki", max: 8, recharge: "short", shortRestRegain: null, pool: true, sources: ["Ki"],
};

function mountCard(granted: GrantedFeature, pools: ResourcePool[] = []) {
  return mount(CharacterFeatureCard, {
    props: { granted, pools, remaining: () => 5 },
    global: { stubs: { RichTextViewer: true } },
  });
}

describe("CharacterFeatureCard", () => {
  it("shows the scaling value in the title", () => {
    const mechanics: FeatureMechanics = { scaling: { label: "Sneak Attack", values: { "1": "1d6" } } };
    const w = mountCard({ feature: feature("Sneak Attack", mechanics), mechanics, grant: classGrant([1]), scalingValue: "3d6" });
    expect(w.text()).toContain("Sneak Attack · 3d6");
  });

  it("shows the activation badge and a single level", () => {
    const mechanics: FeatureMechanics = { activation: "bonus_action" };
    const w = mountCard({ feature: feature("Flurry", mechanics), mechanics, grant: classGrant([2]), scalingValue: null });
    expect(w.text()).toContain("Bonus Action");
    expect(w.text()).toContain("Level 2");
  });

  it("lists every level an ability score improvement is gained", () => {
    const mechanics: FeatureMechanics = {};
    const w = mountCard({ feature: feature("Ability Score Improvement", mechanics), mechanics, grant: classGrant([4, 8]), scalingValue: null });
    expect(w.text()).toContain("Levels 4, 8");
  });

  it("names what the feature spends from the pool label", () => {
    const mechanics: FeatureMechanics = { spends: { key: "ki", amount: 1 } };
    const w = mountCard({ feature: feature("Stunning Strike", mechanics), mechanics, grant: classGrant([5]), scalingValue: null }, [kiPool]);
    expect(w.text()).toContain("Spends 1 Ki");
  });

  it("still shows a feature that has no text and no mechanics", () => {
    const mechanics: FeatureMechanics = {};
    const w = mountCard({ feature: feature("Unarmored Movement", mechanics), mechanics, grant: classGrant([2]), scalingValue: null });
    expect(w.text()).toContain("Unarmored Movement");
  });

  it("labels an origin feat", () => {
    const mechanics: FeatureMechanics = {};
    const w = mountCard({
      feature: { ...feature("Alert", mechanics), kind: "feat", feat_category: "origin" },
      mechanics, grant: { kind: "feat", via: "origin", atLevel: null }, scalingValue: null,
    });
    expect(w.text()).toContain("Origin feat");
  });

  it("names an origin feat with the variant its background chose", () => {
    const mechanics: FeatureMechanics = {};
    const w = mount(CharacterFeatureCard, {
      props: {
        granted: {
          feature: { ...feature("Magic Initiate", mechanics), kind: "feat", feat_category: "origin" },
          mechanics, grant: { kind: "feat", via: "origin", atLevel: null }, scalingValue: null,
        },
        pools: [],
        remaining: () => null,
        variant: "Wizard",
      },
    });
    expect(w.text()).toContain("Magic Initiate (Wizard)");
  });
  it("says nothing about spending for a feature that spends nothing", () => {
    const mechanics: FeatureMechanics = { activation: "action" };
    const w = mountCard({ feature: feature("Second Wind", mechanics), mechanics, grant: classGrant([1]), scalingValue: null }, [kiPool]);
    expect(w.text()).not.toContain("Spends");
  });

  it("gives a feat taken at a level its category and level, but a class feature no category", () => {
    const mechanics: FeatureMechanics = {};
    const feat = mountCard({
      feature: { ...feature("Tough", mechanics), kind: "feat", feat_category: "general" } as ClassFeature,
      mechanics, grant: { kind: "feat", via: "level", atLevel: 4 }, scalingValue: null,
    });
    expect(feat.text()).toContain("General");
    expect(feat.text()).toContain("Level 4");
    const classFeature = mountCard({
      feature: { ...feature("Stray", mechanics), feat_category: "general" } as ClassFeature,
      mechanics, grant: classGrant([3]), scalingValue: null,
    });
    expect(classFeature.text()).not.toContain("General");
    const unplaced = mountCard({
      feature: { ...feature("Tough", mechanics), kind: "feat", feat_category: "general" } as ClassFeature,
      mechanics, grant: { kind: "feat", via: "level", atLevel: null }, scalingValue: null,
    });
    expect(unplaced.text()).not.toContain("Level");
  });
});

describe("CharacterFeatureCard effects", () => {
  const shell: FeatureMechanics = { passive: [{ kind: "armor_restriction", forbids: ["heavy"] }] };

  // Bug: a feature given to a character showing its name and nothing it does, so a bespoke armour rule could not be read off the sheet.
  it("lists the effects of a feature given to the character", () => {
    const w = mountCard({ feature: feature("Tortle Shell", shell, "words"), mechanics: shell, grant: { kind: "granted", atLevel: null }, scalingValue: null });
    expect(w.text()).toContain("Can't use heavy armor");
  });

  it("lists the effects of a feature with no words of its own, and leaves one with words to its words", () => {
    const bare = mountCard({ feature: feature("Shell", shell), mechanics: shell, grant: classGrant([1]), scalingValue: null });
    expect(bare.text()).toContain("Can't use heavy armor");
    const worded = mountCard({ feature: feature("Shell", shell, "words"), mechanics: shell, grant: classGrant([1]), scalingValue: null });
    expect(worded.text()).not.toContain("Can't use heavy armor");
  });

  // Bug caught: two effects that describe the same way gave duplicate v-for keys.
  it("lists two effects that read alike without a duplicate key", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const ac = (value: number): PassiveEffect => ({ kind: "ac_bonus", add: [{ kind: "flat", value }] });
    const grantOf = (passive: FeatureMechanics["passive"]) => {
      const mechanics: FeatureMechanics = { passive };
      return { feature: feature("Charm", mechanics), mechanics, grant: { kind: "granted" } as GrantedFeature["grant"], scalingValue: null } as GrantedFeature;
    };
    const w = mountCard(grantOf([ac(3), ac(1), ac(1), ac(4)]));
    expect(w.findAll("li").length).toBe(4);
    // Vue checks keys when a list changes around its repeats, not on the first draw.
    await w.setProps({ granted: grantOf([ac(3), ac(5), ac(1), ac(1), ac(6), ac(4)]) });
    expect(w.findAll("li").length).toBe(6);
    expect(warn.mock.calls.filter((c) => String(c[0]).includes("Duplicate keys"))).toEqual([]);
    warn.mockRestore();
  });
});

describe("CharacterFeatureCard spellcasting link", () => {
  const grantOf = (name: string, mechanics: FeatureMechanics, description: string | null) =>
    ({ feature: feature(name, mechanics, description), mechanics, grant: classGrant([1]), scalingValue: null }) as GrantedFeature;

  // Bug: the link was decided by "spellcasting" in the name, so a Cleric's damage feature "Potent Spellcasting"
  // opened the spells page instead of expanding, and a renamed casting feature did not link at all.
  it("links the feature that unlocks spellcasting, by its effect and not its name", async () => {
    const casts: FeatureMechanics = { passive: [{ kind: "unlocks", system: "spellcasting" }] };
    const w = mountCard(grantOf("Arcane Craft", casts, "words"));
    await w.find("button").trigger("click");
    expect(w.emitted("navigate-spells")).toBeTruthy();
  });

  it("does not link a feature that only has spellcasting in its name", async () => {
    const w = mountCard(grantOf("Potent Spellcasting", {}, "words"));
    await w.find("button").trigger("click");
    expect(w.emitted("navigate-spells")).toBeFalsy();
    expect(w.find("button").attributes("aria-expanded")).toBe("true");
  });
});
