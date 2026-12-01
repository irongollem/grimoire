import { describe, expect, it } from "vitest";
import type { Item, ItemIndexEntry } from "@/types/item.types";
import { addBases, baseCandidates, canHaveBases, namePreview, QUICK_ADDS, quickAddsFor, removeBase, setBasePicture, setBasesName } from "./itemBasesDraft";

const row = (over: Partial<Item>): Item => ({ id: "x", name: "X", item_type: "weapon", subtype: "Martial Melee Weapons", properties: [], weapon_range: null, armor: null, ...over }) as Item;
const quick = (key: string) => QUICK_ADDS.find((q) => q.key === key)!;

describe("what can come on bases", () => {
  it("weapons, armor, shields and ammunition only", () => {
    expect(["weapon", "armor", "shield", "ammunition"].every((t) => canHaveBases(t as never))).toBe(true);
    expect(canHaveBases("ring")).toBe(false);
  });

  // Bug caught: a magic or own-bases row offered as a base would nest an entry inside an entry.
  it("offers only the library's mundane rows of the type that have no bases", () => {
    const e = (over: Partial<ItemIndexEntry>) => ({ id: "a", item_type: "weapon", rarity: "mundane", is_shared: true, bases: null, ...over }) as ItemIndexEntry;
    const index = [e({ id: "ok" }), e({ id: "magic", rarity: "rare" }), e({ id: "own", is_shared: false }), e({ id: "armor", item_type: "armor" }), e({ id: "entry", bases: { items: [{ item: "ok" }] } })];
    expect(baseCandidates(index, "weapon").map((c) => c.id)).toEqual(["ok"]);
  });
});

describe("quick adds", () => {
  // Bug caught: "All swords" took every martial weapon, so a Flame Tongue could come on a war pick.
  it("swords and axes are told apart by what the row is", () => {
    expect(quick("swords").matches(row({ name: "Longsword" }))).toBe(true);
    expect(quick("swords").matches(row({ name: "Battleaxe" }))).toBe(false);
    expect(quick("axes").matches(row({ name: "Greataxe" }))).toBe(true);
    expect(quick("axes").matches(row({ name: "Longsword" }))).toBe(false);
  });

  // Bug caught: a longbow counted as melee, since only the subtype said otherwise.
  it("melee and ranged split on the row's data", () => {
    const bow = row({ name: "Longbow", subtype: "Martial Ranged Weapons" });
    expect(quick("ranged").matches(bow)).toBe(true);
    expect(quick("melee").matches(bow)).toBe(false);
    expect(quick("melee").matches(row({ name: "Mace" }))).toBe(true);
  });

  // Bug caught: heavy armor quick add included medium armor because the category was ignored.
  it("armor is read from armor.category, and a shield is never body armor", () => {
    const heavy = row({ item_type: "armor", armor: { kind: "body", category: "heavy", base: 18, dex: "none" } });
    const shield = row({ item_type: "shield", armor: { kind: "shield", bonus: 2 } });
    expect(quick("heavy").matches(heavy)).toBe(true);
    expect(quick("medium").matches(heavy)).toBe(false);
    expect(quick("heavy").matches(shield)).toBe(false);
    expect(quick("shields").matches(shield)).toBe(true);
  });

  it("each type is offered its own", () => {
    expect(quickAddsFor("shield").map((q) => q.key)).toEqual(["shields"]);
    expect(quickAddsFor("ammunition")).toEqual([]);
  });
});

describe("editing the list", () => {
  // Bug caught: a quick add after a hand-picked picture replaced the list and lost the picture.
  it("adds only what is not listed and keeps the pictures", () => {
    const current = { items: [{ item: "a", image_url: "u" }] };
    expect(addBases(current, [{ id: "a" }, { id: "b" }])).toEqual({ items: [{ item: "a", image_url: "u" }, { item: "b" }] });
    expect(addBases(null, [])).toBeNull();
  });

  // Bug caught: removing the last base left `bases: {items: []}`, which the database refuses and the item then could not be saved.
  it("an emptied list is no bases", () => {
    expect(removeBase({ name: "{base} of X", items: [{ item: "a" }] }, "a")).toBeNull();
    expect(removeBase({ items: [{ item: "a" }, { item: "b" }] }, "a")).toEqual({ items: [{ item: "b" }] });
  });

  it("sets and clears one base's picture", () => {
    const current = { items: [{ item: "a" }, { item: "b", image_url: "old" }] };
    expect(setBasePicture(current, "a", "new", { x: 1, y: 2 }).items[0]).toEqual({ item: "a", image_url: "new", focal_point: { x: 1, y: 2 } });
    // Bug caught: removing a picture kept its focal point, so the next upload landed off-centre.
    expect(setBasePicture(current, "b", null, { x: 1, y: 2 }).items[1]).toEqual({ item: "b" });
  });

  it("an empty pattern is no pattern", () => {
    expect(setBasesName({ items: [{ item: "a" }] }, "{base} of X").name).toBe("{base} of X");
    expect("name" in setBasesName({ name: "{base} of X", items: [{ item: "a" }] }, "  ")).toBe(false);
  });

  it("previews the first base's name, as heldItem will name it", () => {
    expect(namePreview("Wounding", "{base} of Wounding", "Longsword")).toBe("Longsword of Wounding");
    expect(namePreview("Flame Tongue", undefined, "Longsword")).toBe("Flame Tongue (Longsword)");
  });
});
