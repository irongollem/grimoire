import { describe, expect, it } from "vitest";
import type { Item } from "../../types/item.types";
import { composeHeld, hasBases, heldItem, listedBase, rowIdsOf } from "./heldItem";

function item(over: Partial<Item> & Pick<Item, "id" | "name">): Item {
  return {
    item_type: "gear", subtype: null, rarity: "mundane", weight: null, cost: null, damage_rolls: null, armor: null,
    properties: [], mastery: null, weapon_range: null, versatile_damage: null, tags: [], image_url: null, image_focal_point: null,
    ...over,
  } as unknown as Item;
}

const flame = item({
  id: "srd_flame_tongue", name: "Flame Tongue", rarity: "rare", item_type: "weapon", tags: ["magic"], image_url: "entry.webp",
  bases: { items: [{ item: "srd_longsword", image_url: "longsword.webp", focal_point: { x: 1, y: 2 } }, { item: "srd_greatsword" }] },
});
const longsword = item({ id: "srd_longsword", name: "Longsword", item_type: "weapon", weight: 3, cost: "15 gp", tags: ["martial"], properties: ["versatile"] });
const greatsword = item({ id: "srd_greatsword", name: "Greatsword", item_type: "weapon", weight: 6, cost: "50 gp", tags: ["martial"] });

describe("heldItem", () => {
  // Bug caught: the whole reference not being the held item's id, so two bases of one entry collide in every id-keyed map.
  it("is held under the whole reference, with what the thing is from the base and the magic from the entry", () => {
    const held = heldItem(flame, longsword);
    expect(held.id).toBe("srd_flame_tongue@srd_longsword");
    expect(held.weight).toBe(3);
    expect(held.properties).toEqual(["versatile"]);
    expect(held.rarity).toBe("rare");
    expect(held.subtype).toBe("Longsword");
    expect([...held.tags].sort()).toEqual(["magic", "martial"]);
  });

  // Bug caught: the default name missing the base, so every Flame Tongue is just "Flame Tongue".
  it("names it 'Entry (Base)' unless the entry gives a pattern", () => {
    expect(heldItem(flame, longsword).name).toBe("Flame Tongue (Longsword)");
    const patterned = item({ ...flame, id: "srd_vicious", name: "Vicious Weapon", bases: { name: "Vicious {base}", items: [{ item: "srd_longsword" }] } });
    expect(heldItem(patterned, longsword).name).toBe("Vicious Longsword");
  });

  // Bug caught: the base's picture shadowing the listed one, or a listing without a picture wiping the entry's.
  it("takes the listing's picture when it has one, else the entry's", () => {
    const withPicture = heldItem(flame, longsword);
    expect(withPicture.image_url).toBe("longsword.webp");
    expect(withPicture.image_focal_point).toEqual({ x: 1, y: 2 });
    expect(heldItem(flame, greatsword).image_url).toBe("entry.webp");
  });

  // Bug caught: the price ignoring the base (a rare Flame Tongue longsword at 4,000 gp).
  it("prices it from the rarity and the base", () => {
    expect(heldItem(flame, longsword).cost).toBe("4,015 gp");
    expect(heldItem(flame, greatsword).cost).toBe("4,050 gp");
  });

  // Bug caught: a stored item vanishing from the screen when its entry no longer lists the base it was held on.
  it("still composes a base the entry no longer lists", () => {
    const edited = item({ ...flame, bases: { items: [{ item: "srd_greatsword" }] } });
    expect(heldItem(edited, longsword).id).toBe("srd_flame_tongue@srd_longsword");
    expect(listedBase(edited, "srd_longsword")).toBeUndefined();
  });
});

describe("composeHeld", () => {
  const rows = new Map([flame, longsword, greatsword].map((i) => [i.id, i]));

  // Bug caught: two bases of one entry collapsing to one item, or an entry with no base being composed with something.
  it("composes each reference separately and leaves an entry with no base as it is", () => {
    const [a, b, c] = composeHeld(["srd_flame_tongue@srd_longsword", "srd_flame_tongue@srd_greatsword", "srd_longsword"], rows);
    expect([a.id, b.id, c.id]).toEqual(["srd_flame_tongue@srd_longsword", "srd_flame_tongue@srd_greatsword", "srd_longsword"]);
    expect(a.name).not.toBe(b.name);
  });

  // Bug caught: a reference whose base row was not read throwing (or vanishing), costing the whole inventory a render.
  it("gives the bare entry, under the reference, when its base was not found", () => {
    const [held] = composeHeld(["srd_flame_tongue@srd_missing"], rows);
    expect(held.id).toBe("srd_flame_tongue@srd_missing");
    expect(held.name).toBe("Flame Tongue");
  });

  // Bug caught: a reference to an entry that is gone producing a made-up item.
  it("gives nothing for an entry that was not found", () => {
    expect(composeHeld(["srd_nothing@srd_longsword", "srd_nothing"], rows)).toEqual([]);
  });
});

describe("rowIdsOf and hasBases", () => {
  // Bug caught: the base's row never read, so the composed item has nothing to compose from; or a row read twice.
  it("names the entries and the bases once each", () => {
    expect(rowIdsOf(["a@x", "a@y", "b", "a@x"]).sort()).toEqual(["a", "b", "x", "y"]);
  });

  // Bug caught: an empty list counted as "has bases", forcing a base pick on an entry that has nothing to pick.
  it("has bases only with a non-empty list", () => {
    expect(hasBases(flame)).toBe(true);
    expect(hasBases({ bases: { items: [] } })).toBe(false);
    expect(hasBases({})).toBe(false);
  });
});
