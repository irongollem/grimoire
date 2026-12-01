import { describe, expect, it } from "vitest";
import { weaponMagicFor } from "./carriedWeaponMagic.ts";
import { NO_WEAPON_BONUSES } from "./weaponMagic.ts";
import type { PartyInventoryItem } from "../../types/inventory.types.ts";
import type { Item } from "../../types/item.types.ts";

const inv = (over: Partial<PartyInventoryItem> = {}) => ({ id: "w", is_identified: true, is_attuned: false, ...over }) as PartyInventoryItem;
const gear = (over: Partial<Item>) => ({ requires_attunement: false, mechanics: {}, charges: null, tags: [], properties: [], subtype: null, name: "Thing", ...over }) as unknown as Item;
const none = () => null;

describe("weaponMagicFor", () => {
  // Bug: a custom weapon with no catalogue item took the magic of whatever ammunition lay in the quiver.
  it("is nothing for a weapon with no item", () => {
    expect(weaponMagicFor(inv(), null, () => inv({ id: "a" }), () => gear({ mechanics: { weapon: { attack: 1 } } }))).toEqual({ held: NO_WEAPON_BONUSES, fired: NO_WEAPON_BONUSES });
  });

  // Bug: the piece a bow fires was left out, or counted for a weapon that fires none (a sword in a belt with arrows).
  it("adds the next piece's magic to a weapon that draws ammunition, and to no other", () => {
    const bow = gear({ subtype: "shortbow", properties: ["ammunition"], mechanics: { weapon: { attack: 1, crit_from: 19 } } });
    const arrow = gear({ tags: ["arrow"], mechanics: { weapon: { attack: 1, damage: 2, crit_from: 18 } } });
    const piece = inv({ id: "q" });
    const fired = weaponMagicFor(inv(), bow, () => piece, () => arrow);
    expect(fired.held.attack).toBe(1);
    expect(fired.fired).toMatchObject({ attack: 2, damage: 2, critFrom: 18 });
    expect(weaponMagicFor(inv(), gear({ mechanics: { weapon: { attack: 1 } } }), () => piece, () => arrow).fired.attack).toBe(1);
    expect(weaponMagicFor(inv(), bow, none, () => arrow).fired.attack).toBe(1);
  });

  // Bug: a self-charged rifle drew a piece of "ammunition" that does not exist for it.
  it("adds no piece to a self-charged weapon", () => {
    const rifle = gear({ subtype: "ranged", properties: ["ammunition"], charges: 5, mechanics: { weapon: { attack: 1 } } });
    expect(weaponMagicFor(inv(), rifle, () => inv({ id: "q" }), () => gear({ mechanics: { weapon: { attack: 1 } } })).fired.attack).toBe(1);
  });
});
