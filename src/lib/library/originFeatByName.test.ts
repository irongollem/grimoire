import { describe, expect, it } from "vitest";
import { originFeatByName, parseOriginFeatText } from "@/lib/library/originFeatByName";
import type { ClassFeature } from "@/types/feature.types";

describe("parseOriginFeatText", () => {
  it("splits a name + parenthetical variant", () => {
    expect(parseOriginFeatText("Magic Initiate (Cleric)")).toEqual({ name: "Magic Initiate", variant: "Cleric" });
  });

  it("returns a bare name with no variant when there are no parens", () => {
    expect(parseOriginFeatText("Alert")).toEqual({ name: "Alert", variant: null });
  });

  it("returns null for empty/whitespace input", () => {
    expect(parseOriginFeatText("")).toBeNull();
    expect(parseOriginFeatText("   ")).toBeNull();
    expect(parseOriginFeatText(null)).toBeNull();
    expect(parseOriginFeatText(undefined)).toBeNull();
  });
});

describe("originFeatByName", () => {
  const feat: ClassFeature = {
    id: "feat-1", user_id: null, campaign_id: null, name: "Magic Initiate", description: null,
    kind: "feat", feat_category: "origin", prerequisites: null, repeatable: true, ability_increase: null, mechanics: {},
    source: "srd-2024", prerequisite: null, tags: [], open5e_import: true, created_at: "", updated_at: "",
    conceptual_key: "magic_initiate",
  };

  it("resolves a name to the reference a background stores: the row's id and the variant", () => {
    expect(originFeatByName({ name: "Magic Initiate", variant: "Cleric" }, [feat], "2024")).toEqual({ feature_id: "feat-1", variant: "Cleric" });
  });

  it("returns null when no feat matches, so the caller can say so instead of storing a name", () => {
    expect(originFeatByName({ name: "Alert", variant: null }, [feat], "2024")).toBeNull();
    expect(originFeatByName(null, [feat], "2024")).toBeNull();
  });

  it("skips a row of another edition", () => {
    const alert2014: ClassFeature = { ...feat, id: "a14", name: "Alert", conceptual_key: "alert", ruleset: "2014", feat_category: null };
    const alert2024: ClassFeature = { ...alert2014, id: "a24", ruleset: "2024", feat_category: "origin" };
    expect(originFeatByName({ name: "Alert", variant: null }, [alert2014, alert2024], "2024")?.feature_id).toBe("a24");
    expect(originFeatByName({ name: "Alert", variant: null }, [alert2014], "2024")).toBeNull();
  });

  it("skips an official feat of another category and a feature that is not a feat", () => {
    const general: ClassFeature = { ...feat, id: "g", feat_category: "general" };
    const feature: ClassFeature = { ...feat, id: "f", kind: "feature" };
    expect(originFeatByName({ name: "Magic Initiate", variant: null }, [general, feature], "2024")).toBeNull();
  });

  it("accepts a homebrew feat with no category, and prefers an official row over it", () => {
    const homebrew: ClassFeature = { ...feat, id: "h", feat_category: null, ruleset: null, user_id: "u1" };
    expect(originFeatByName({ name: "Magic Initiate", variant: null }, [homebrew], "2024")?.feature_id).toBe("h");
    expect(originFeatByName({ name: "Magic Initiate", variant: null }, [homebrew, feat], "2024")?.feature_id).toBe("feat-1");
  });
});
