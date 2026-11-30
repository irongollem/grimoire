import { describe, expect, it } from "vitest";
import { returnPathOf, withGrantedFeature, withoutGrantedFeature } from "./extraFeatures";

describe("extra features on class_choices", () => {
  // Bug caught: giving a feature replacing the whole class_choices, wiping the character's other picks.
  it("adds the feature and keeps every other key", () => {
    expect(withGrantedFeature({ fighting_style: ["archery"] }, "f1")).toEqual({ fighting_style: ["archery"], granted_features: ["f1"] });
  });

  // Bug caught: a feature given twice listed twice, so removing it once left it standing.
  it("does not list a feature twice", () => {
    expect(withGrantedFeature({ granted_features: ["f1"] }, "f1")).toEqual({ granted_features: ["f1"] });
  });

  it("removes one feature and keeps the others", () => {
    expect(withoutGrantedFeature({ granted_features: ["f1", "f2"], feats: ["x"] }, "f1")).toEqual({ granted_features: ["f2"], feats: ["x"] });
  });

  // Bug caught: an emptied list left behind as an empty array, which the character's choices then carry for ever.
  it("drops the key when the last one goes", () => {
    expect(withoutGrantedFeature({ granted_features: ["f1"], feats: ["x"] }, "f1")).toEqual({ feats: ["x"] });
  });

  // Bug caught: untrusted jsonb (a string where a list belongs) crashing the add instead of starting a fresh list.
  it("starts a fresh list over a malformed value", () => {
    expect(withGrantedFeature({ granted_features: "f9" }, "f1")).toEqual({ granted_features: ["f1"] });
  });
});

describe("returnPathOf", () => {
  // Bug caught: the editor following a returnTo to another site or a protocol-relative address, an open redirect.
  it("follows a path of this app and nothing else", () => {
    expect(returnPathOf("/play/features?x=1")).toBe("/play/features?x=1");
    expect(returnPathOf("//evil.example/x")).toBeNull();
    expect(returnPathOf("https://evil.example")).toBeNull();
    expect(returnPathOf(["/a"])).toBeNull();
    expect(returnPathOf(undefined)).toBeNull();
  });
});
