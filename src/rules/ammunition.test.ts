import { describe, it, expect } from "vitest";
import {
  weaponAmmoTag,
  ammoTagFromName,
  isRangedWeaponItem,
  weaponUsesChargesAsAmmo,
  ANY_AMMO_TAG,
} from "@/rules/ammunition";

type WeaponShape = Parameters<typeof weaponAmmoTag>[0];
function weapon(overrides: Partial<WeaponShape>): WeaponShape {
  return { subtype: null, tags: [], properties: [], ...overrides };
}

type ChargedWeaponShape = WeaponShape & { charges: number | null };
function chargedWeapon(overrides: Partial<ChargedWeaponShape>): ChargedWeaponShape {
  return { ...weapon({}), charges: null, ...overrides };
}

describe("weaponAmmoTag", () => {
  it.each([
    ["Shortbow", "arrow"],
    ["Longbow", "arrow"],
    ["Crossbow, Heavy", "bolt"],
    ["Sling", "bullet"],
    ["Blowgun", "needle"],
    ["Dart", "dart"],
  ] as const)("reads the %s subtype as %s ammunition", (subtype, tag) => {
    expect(weaponAmmoTag(weapon({ subtype }))).toBe(tag);
  });

  it("classifies a crossbow subtype as bolt, not arrow", () => {
    expect(weaponAmmoTag(weapon({ subtype: "Crossbow, Hand" }))).toBe("bolt");
  });

  it("prefers an explicit ammo tag over the subtype", () => {
    expect(weaponAmmoTag(weapon({ subtype: "Shortbow", tags: ["bolt"] }))).toBe("bolt");
  });

  it("maps a firearm tag to firearm-bullet", () => {
    expect(weaponAmmoTag(weapon({ tags: ["firearm"] }))).toBe("firearm-bullet");
  });

  it("returns null for a melee weapon", () => {
    expect(weaponAmmoTag(weapon({ subtype: "Longsword" }))).toBeNull();
  });

  it("classifies a homebrew bow with only the ammunition property as the generic 'any' tag", () => {
    expect(weaponAmmoTag(weapon({ properties: ["ammunition"] }))).toBe(ANY_AMMO_TAG);
  });

  // Bug caught (#1305): a weapon was recognised by its name, so a homebrew "Longbow" (or a "Bowl") that is no
  // ranged weapon asked for arrows. The item carries no name here at all: tags and subtype decide.
  it("has no way to read a name: a weapon with no tags, subtype or ammunition property needs no ammo", () => {
    expect(weaponAmmoTag({ ...weapon({}), name: "Longbow" } as WeaponShape)).toBeNull();
    expect(isRangedWeaponItem({ ...weapon({}), name: "Longbow" } as WeaponShape)).toBe(false);
  });

  it("draws any ammo for a weapon named Longbow that carries the ammunition property but no subtype or tags", () => {
    expect(weaponAmmoTag({ ...weapon({ properties: ["ammunition"] }), name: "Longbow" } as WeaponShape)).toBe(ANY_AMMO_TAG);
  });
});

describe("isRangedWeaponItem", () => {
  it("is true for a weapon with the ammunition property", () => {
    expect(isRangedWeaponItem(weapon({ properties: ["ammunition"] }))).toBe(true);
  });

  it("is true for a weapon whose subtype names a ranged category", () => {
    expect(isRangedWeaponItem(weapon({ subtype: "Martial Ranged Weapons" }))).toBe(true);
  });

  it("is true for a weapon recognized by weaponAmmoTag (e.g. a shortbow by subtype)", () => {
    expect(isRangedWeaponItem(weapon({ subtype: "Shortbow" }))).toBe(true);
  });

  it("is false for a plain melee weapon", () => {
    expect(isRangedWeaponItem(weapon({ subtype: "Longsword" }))).toBe(false);
  });
});

describe("weaponUsesChargesAsAmmo", () => {
  it("is false for a charged MELEE weapon (its charges are self-charges, not ammo)", () => {
    expect(weaponUsesChargesAsAmmo(chargedWeapon({ subtype: "Quarterstaff", charges: 20 }))).toBe(false);
  });

  it("is true for a charged RANGED weapon (subtype names a ranged category)", () => {
    expect(weaponUsesChargesAsAmmo(chargedWeapon({ subtype: "Martial Ranged Weapons", charges: 30 }))).toBe(true);
  });

  it("is false for a melee weapon with no charges at all", () => {
    expect(weaponUsesChargesAsAmmo(chargedWeapon({ subtype: "Longsword", charges: null }))).toBe(false);
  });
});

describe("ammoTagFromName", () => {
  it("matches the seeded 'Arrows (20)' stack", () => {
    expect(ammoTagFromName("Arrows (20)")).toBe("arrow");
  });

  it("matches 'Crossbow Bolts (20)'", () => {
    expect(ammoTagFromName("Crossbow Bolts (20)")).toBe("bolt");
  });

  it("matches sling bullets", () => {
    expect(ammoTagFromName("Sling Bullets (20)")).toBe("bullet");
  });

  it("classifies firearm ammunition as firearm-bullet", () => {
    expect(ammoTagFromName("Firearm Bullets (10)")).toBe("firearm-bullet");
  });

  it("matches darts", () => {
    expect(ammoTagFromName("Darts (10)")).toBe("dart");
  });

  it("returns null for a non-ammo item", () => {
    expect(ammoTagFromName("Longsword")).toBeNull();
  });
});
