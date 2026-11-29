import { describe, expect, it } from "vitest";
import type { GrantedFeature, ResourcePool } from "@/rules/features/characterFeatures";
import type { ClassFeature } from "@/types/feature.types";
import { featsTakenNow, gainedAtLevel, lowerClasses, poolChanges, projectClasses, projectWildShapeRows, scalingChanges, type ClassRowInfo } from "./levelUpProjection";

const row = (over: Partial<ClassRowInfo> = {}): ClassRowInfo => ({
  id: "r1", className: "Rogue", subclassName: null, levels: 4, classFeatures: { "5": ["a"] }, subclassFeatures: null, armorProficiencies: [], capabilities: [], ...over,
});
const g = (id: string, kind: "class" | "subclass", levelsGained: number[], scalingValue: string | null = null, className = "Rogue"): GrantedFeature => ({
  feature: { id, name: id } as unknown as ClassFeature,
  mechanics: scalingValue === null ? {} : { scaling: { label: "Sneak Attack", values: {} } },
  grant: { kind, className, subclassName: null, classLevel: 5, levelsGained },
  scalingValue,
});

describe("projectClasses", () => {
  it("raises only the chosen row and leaves the before state alone", () => {
    const { before, after } = projectClasses({ rows: [row(), row({ id: "r2", className: "Fighter", levels: 2 })], chosenRowId: "r1", newClass: null, pickedSubclass: null });
    expect(before.map((c) => c.levels)).toEqual([4, 2]);
    expect(after.map((c) => c.levels)).toEqual([5, 2]);
  });

  it("a subclass picked now counts from this level, and a new class is appended", () => {
    const picked = { name: "Thief", features: { "5": ["t"] } };
    const { after } = projectClasses({ rows: [row()], chosenRowId: "r1", newClass: null, pickedSubclass: picked });
    expect(after[0].subclassName).toBe("Thief");
    expect(after[0].subclassMap).toEqual({ "5": ["t"] });
    const added = projectClasses({ rows: [row()], chosenRowId: null, newClass: { className: "Wizard", classFeatures: null, startLevels: 1, capabilities: [] }, pickedSubclass: null });
    expect(added.after.map((c) => `${c.className}${c.levels}`)).toEqual(["Rogue4", "Wizard1"]);
  });
});

describe("gainedAtLevel", () => {
  it("lists class and subclass features gained at the level, each once", () => {
    const list = [g("a", "class", [5]), g("a", "subclass", [5]), g("b", "subclass", [5]), g("c", "class", [1]), g("d", "class", [5], null, "Wizard")];
    expect(gainedAtLevel(list, "Rogue", 5).map((x) => x.feature.id)).toEqual(["a", "b"]);
  });
});

// #1291 wave 2: a classless character holds its first level unspent, so spending it is a level-up at level 1, and
// keying the origin feat on "level 1" granted it a second time (creation had applied it already).
describe("featsTakenNow", () => {
  const feat = (id: string, via: "origin" | "level"): GrantedFeature => ({
    feature: { id, name: id } as unknown as ClassFeature,
    mechanics: {},
    grant: { kind: "feat", via, atLevel: 1 },
    scalingValue: null,
  });
  const granted = [feat("alert", "origin"), feat("tough", "level"), feat("lucky", "level")];

  it("a level-up takes the feat picked now and never the origin feat", () => {
    expect(featsTakenNow(granted, { creation: false, pickedFeatIds: ["tough"] }).map((f) => f.feature.id)).toEqual(["tough"]);
  });

  it("creation takes the origin feat with the character", () => {
    expect(featsTakenNow(granted, { creation: true, pickedFeatIds: [] }).map((f) => f.feature.id)).toEqual(["alert"]);
  });
});

describe("scalingChanges", () => {
  it("names Sneak Attack growing, and skips what did not change", () => {
    const changes = scalingChanges([g("sa", "class", [1], "2d6"), g("x", "class", [1], "1")], [g("sa", "class", [1], "3d6"), g("x", "class", [1], "1")]);
    expect(changes).toEqual([{ featureId: "sa", featureName: "sa", label: "Sneak Attack", from: "2d6", to: "3d6" }]);
  });
});

describe("poolChanges", () => {
  const pool = (key: string, max: number | "unlimited"): ResourcePool => ({ key, label: key, max, recharge: "long", shortRestRegain: null, pool: false, sources: [] });
  it("leaves out a pool whose maximum did not change", () => {
    expect(poolChanges([pool("rage", 3), pool("ki", 2)], [pool("rage", 3), pool("ki", 3)])).toEqual([
      { key: "ki", label: "ki", from: 2, to: 3 },
    ]);
  });
  it("reports a changed maximum and a new pool", () => {
    expect(poolChanges([pool("rage", 3)], [pool("rage", 4), pool("ki", 2)])).toEqual([
      { key: "rage", label: "rage", from: 3, to: 4 },
      { key: "ki", label: "ki", from: null, to: 2 },
    ]);
  });
});

describe("lowerClasses", () => {
  it("drops a class that empties and clears a subclass the level chose", () => {
    const rows = [row({ subclassName: "Thief", subclassFeatures: { "3": ["t"] } }), row({ id: "r2", className: "Wizard", levels: 1 })];
    expect(lowerClasses(rows, "r2", false).map((c) => c.className)).toEqual(["Rogue"]);
    const cleared = lowerClasses(rows, "r1", true);
    expect(cleared[0]).toMatchObject({ levels: 3, subclassName: null, subclassMap: null });
  });
});

describe("projectWildShapeRows", () => {
  const druid = row({ id: "d1", className: "Druid", subclassName: null, levels: 3, capabilities: ["wild_shape"] });

  // Bug: a first druid level taken as a new class was invisible to Wild Shape
  // (the rows came from the existing classes only), so its forms were not offered.
  it("carries the definition's capabilities for a first level taken as a new class", () => {
    const rows = projectWildShapeRows({
      rows: [row()], chosenRowId: null, pickedSubclass: null,
      newClass: { className: "Druid", classFeatures: null, startLevels: 1, capabilities: ["wild_shape"] },
    });
    expect(rows).toEqual([
      { class_name: "Rogue", capabilities: [], subclass_name: null, levels: 4 },
      { class_name: "Druid", capabilities: ["wild_shape"], subclass_name: null, levels: 1 },
    ]);
  });

  // Bug: using the pre-level druid level would cap CR and uses a level behind.
  it("adds one level to the chosen druid row and the picked subclass, leaving the others", () => {
    const rows = projectWildShapeRows({
      rows: [row(), druid], chosenRowId: "d1", newClass: null,
      pickedSubclass: { name: "Circle of the Moon", features: null },
    });
    expect(rows).toEqual([
      { class_name: "Rogue", capabilities: [], subclass_name: null, levels: 4 },
      { class_name: "Druid", capabilities: ["wild_shape"], subclass_name: "Circle of the Moon", levels: 4 },
    ]);
  });
});
