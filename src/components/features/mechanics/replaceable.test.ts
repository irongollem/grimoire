import { describe, expect, it } from "vitest";
import type { ClassFeature } from "@/types/feature.types";
import { classHoldingKey, classNames, replaceableFeatures, type ClassTable } from "./replaceable";

const f = (id: string, name: string, extra: Partial<ClassFeature> = {}) =>
  ({ id, name, kind: "feature", mechanics: {}, ruleset: "2014", conceptual_key: `${id}_key`, ...extra }) as unknown as ClassFeature;

const ranger: ClassTable = { class_name: "Ranger", ruleset: "2014", features: { "3": ["prim"], "1": ["fav"] } };
const druid: ClassTable = { class_name: "Druid", ruleset: "2014", features: { "2": ["wild"] } };
const ranger2024: ClassTable = { class_name: "Ranger", ruleset: "2024", features: { "1": ["fav24"] } };
const features = [
  f("prim", "Primeval Awareness"),
  f("fav", "Favored Enemy"),
  f("wild", "Wild Shape"),
  f("fav24", "Favored Enemy", { ruleset: "2024" }),
  f("optional", "Primal Awareness", { mechanics: { replaces: "prim_key" } }),
  f("feat", "Alert", { kind: "feat" }),
];

describe("replaceableFeatures", () => {
  it("lists only the chosen class's own features, by level, keyed by conceptual_key", () => {
    expect(replaceableFeatures([ranger, druid], "Ranger", features, "2014")).toEqual([
      { key: "fav_key", label: "Favored Enemy", level: 1 },
      { key: "prim_key", label: "Primeval Awareness", level: 3 },
    ]);
  });
  it("leaves out another edition's table and features", () => {
    expect(replaceableFeatures([ranger, ranger2024], "Ranger", features, "2014").map((x) => x.key)).toEqual(["fav_key", "prim_key"]);
    expect(replaceableFeatures([ranger, ranger2024], "Ranger", features, "2024").map((x) => x.key)).toEqual(["fav24_key"]);
  });
  it("never offers an optional feature or a feat as a target", () => {
    const withExtras: ClassTable = { ...ranger, features: { "1": ["fav", "optional", "feat"] } };
    expect(replaceableFeatures([withExtras], "Ranger", features, "2014").map((x) => x.label)).toEqual(["Favored Enemy"]);
  });
});

describe("classes", () => {
  it("names each class of the edition once", () => {
    expect(classNames([ranger, ranger2024, druid, { ...ranger, features: {} }], "2014")).toEqual(["Druid", "Ranger"]);
  });
  it("finds the class holding a stored key, so an existing value opens on its class", () => {
    expect(classHoldingKey([ranger, druid], "wild_key", features, "2014")).toBe("Druid");
    expect(classHoldingKey([ranger, druid], "nope", features, "2014")).toBeNull();
  });
});
