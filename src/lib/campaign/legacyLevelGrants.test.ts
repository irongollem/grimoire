import { describe, expect, it } from "vitest";
import { exportedLevelGrant, levelGrantsOfFile } from "./legacyLevelGrants";

const entry = (class_name: string) => ({ class_name, is_new_class: false, hp_gained: 6 });
const classes = [
  { party_member_id: "m1", levels: 3 },
  { party_member_id: "m1", levels: 1 },
  { party_member_id: "other", levels: 9 },
];
const grantsOf = (members: Record<string, unknown>[], classRows = classes, levelGrants?: Record<string, unknown>[]) =>
  levelGrantsOfFile({ members, classRows, levelGrants });

describe("levelGrantsOfFile for a file written before levels were grants", () => {
  // Bug caught: the restored character was given the start level by arrival and kept it beside its class rows.
  it("makes one spent grant per class level, with the record the file kept for it, then the unspent ones", () => {
    const [grants] = [...grantsOf([{ id: "m1", unspent_levels: 2, level_choices: { "1": entry("Fighter"), "3": entry("Wizard") } }]).values()];
    expect(grants).toHaveLength(6);
    expect(grants!.map((g) => g.level)).toEqual([1, 2, 3, 4, null, null]);
    expect(grants![0]!.record).toEqual(entry("Fighter"));
    expect(grants![1]!.record).toBeNull();
    expect(grants![2]!.record).toEqual(entry("Wizard"));
    expect(grants!.every((g) => g.taken_back_at === null && g.source === "start")).toBe(true);
  });

  it("counts only the character's own class rows", () => {
    const grants = grantsOf([{ id: "m2", unspent_levels: 0 }]).get("m2")!;
    expect(grants).toEqual([]);
  });

  // Bug caught: the dropped `level` was read as nothing, so a level 7 character with Fighter 4 came back at level 4.
  it("holds what a legacy `level` leaves over the class rows as unspent", () => {
    const grants = grantsOf([{ id: "m1", level: 7 }]).get("m1")!;
    expect(grants.map((g) => g.level)).toEqual([1, 2, 3, 4, null, null, null]);
  });

  it("gives a classless file character its unspent levels and no spent one", () => {
    const grants = grantsOf([{ id: "m2", unspent_levels: 1 }]).get("m2")!;
    expect(grants).toEqual([{ source: "start", taken_back_at: null, level: null, record: null }]);
  });

  it("never passes level 20, however the file counts", () => {
    const grants = grantsOf([{ id: "m1", unspent_levels: 40 }], [{ party_member_id: "m1", levels: 18 }]).get("m1")!;
    expect(grants).toHaveLength(20);
    expect(grants.filter((g) => g.level === null)).toHaveLength(2);
  });

  it("refuses a count of unspent levels it cannot read, naming the character", () => {
    expect(() => grantsOf([{ id: "m1", name: "Ayla", unspent_levels: "two" }])).toThrow(/Ayla/);
  });

  it("restores a character that carries neither counter as holding nothing beyond its class rows", () => {
    expect(grantsOf([{ id: "m1" }]).get("m1")!.map((g) => g.level)).toEqual([1, 2, 3, 4]);
  });
});

describe("levelGrantsOfFile for a file that carries its grants", () => {
  const fileGrants = [
    { party_member_id: "m1", source: "dm", taken_back_at: null, level: 1, record: entry("Cleric"), created_at: "2026-11-01T10:00:00Z" },
    { party_member_id: "m1", source: "dm", taken_back_at: "2026-11-02T10:00:00Z", level: null, record: null },
    { party_member_id: "other", source: "start", taken_back_at: null, level: null, record: null },
  ];

  // Bug caught: the file's grants were ignored and rebuilt from the class rows, losing who handed out each level and a taken-back one.
  it("restores the file's own grants for the character, and none of another's", () => {
    const grants = grantsOf([{ id: "m1" }], classes, fileGrants).get("m1")!;
    expect(grants).toEqual([
      { source: "dm", taken_back_at: null, level: 1, record: entry("Cleric"), created_at: "2026-11-01T10:00:00Z" },
      { source: "dm", taken_back_at: "2026-11-02T10:00:00Z", level: null, record: null },
    ]);
  });

  // Bug caught: a character with no grants in a file that has them was handed the legacy rebuild, a level the file never held.
  it("lets a character the file lists no grants for hold none", () => {
    expect(grantsOf([{ id: "m3", unspent_levels: 5 }], classes, fileGrants).get("m3")).toEqual([]);
  });

  it("refuses a grant with a source the database does not know, rather than guessing one", () => {
    expect(() => grantsOf([{ id: "m1", name: "Ayla" }], classes, [{ party_member_id: "m1", source: "gift", level: null }])).toThrow(/Ayla/);
  });

  it("refuses a level outside 1 to 20", () => {
    expect(() => grantsOf([{ id: "m1" }], classes, [{ party_member_id: "m1", source: "dm", level: 21, record: null }])).toThrow(/not a level/);
  });
});

describe("exportedLevelGrant", () => {
  // Bug caught: a bundle carried the account that handed a level out, which another user then imports.
  it("keeps the level's facts and drops who gave it and its row id", () => {
    const row = { id: "g1", party_member_id: "m1", granted_by: "user-1", source: "dm", taken_back_at: null, level: null, record: null, created_at: "t", updated_at: "u" };
    expect(exportedLevelGrant(row)).toEqual({ party_member_id: "m1", source: "dm", taken_back_at: null, level: null, record: null, created_at: "t" });
  });
});
