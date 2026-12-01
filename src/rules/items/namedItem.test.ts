import { describe, expect, it } from "vitest";
import { baseNamed, findNamed, refNamed } from "./namedItem";

const sword = { id: "srd_longsword", name: "Longsword" };
const hand = { id: "srd_hand", name: "Crossbow, hand" };
const plate = { id: "srd_plate", name: "Plate Armor" };
const half = { id: "srd_half", name: "Half Plate Armor" };
const vicious = { id: "srd_vicious", name: "Vicious Weapon", bases: { name: "Vicious {base}", items: [{ item: "srd_longsword" }, { item: "srd_hand" }] } };
const mithral = { id: "srd_mithral", name: "Mithral Armor", bases: { items: [{ item: "srd_plate" }, { item: "srd_half" }] } };
const pool = [sword, hand, plate, half, vicious, mithral];
const nameOf = (id: string) => pool.find((r) => r.id === id)?.name;

describe("findNamed", () => {
  // Bug caught: a generated "Vicious Longsword" found nothing once its own row was folded into the entry.
  it("finds the row of that name, and an entry by what it is called on a base", () => {
    expect(findNamed(pool, " longsword ")?.id).toBe("srd_longsword");
    expect(findNamed(pool, "Vicious Hand Crossbow")?.id).toBe("srd_vicious");
    expect(findNamed(pool, "Mithral Armor (Plate Armor)")?.id).toBe("srd_mithral");
  });

  // Bug caught: part of a name adopting an entry ("Longsword of Doom" is nothing in the library).
  it("finds nothing by part of a name", () => {
    expect(findNamed(pool, "Longsword of Doom")).toBeUndefined();
    expect(findNamed(pool, "Vicious")).toBeUndefined();
  });
});

describe("baseNamed and refNamed", () => {
  // Bug caught: the words naming one base and the held item being on another; "half plate" read as "plate".
  it("is on the base the words name, the longest one they name", () => {
    expect(refNamed(vicious, "Vicious Hand Crossbow", nameOf)).toBe("srd_vicious@srd_hand");
    expect(baseNamed(mithral, "mithral half plate", nameOf)).toBe("srd_half");
    expect(baseNamed(mithral, "Mithral Plate", nameOf)).toBe("srd_plate");
  });

  // Bug caught: an entry with bases left on none (the database refuses it), or a plain item put on one.
  it("is on a random base when they name none, and a plain item is itself", () => {
    expect(refNamed(vicious, "Vicious Weapon", nameOf, () => 0.99)).toBe("srd_vicious@srd_hand");
    expect(refNamed(sword, "Longsword", nameOf)).toBe("srd_longsword");
    expect(baseNamed(vicious, "Vicious Longsword", () => undefined)).toBeNull();
  });
});
