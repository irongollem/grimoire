import { describe, expect, it } from "vitest";
import { vetGeneratedItem } from "./itemGeneration.ts";

describe("vetGeneratedItem", () => {
  // Bug caught: the retired armor_class text reaching the client, where something could read armour from prose again.
  it("removes armor_class and keeps every other field", () => {
    const out = vetGeneratedItem({ name: "Plate", armor_class: "18", armor: { kind: "shield", bonus: 2 } }, () => undefined);
    expect(out).not.toHaveProperty("armor_class");
    expect(out.name).toBe("Plate");
    expect(out.armor).toEqual({ kind: "shield", bonus: 2 });
    expect(out.effects).toEqual([]);
  });

  // Bug caught: a dropped effect vanishing silently, so a bad prompt is never noticed.
  it("logs what it drops and does not throw", () => {
    const lines: string[] = [];
    const out = vetGeneratedItem({ effects: [{ kind: "note", text: "x" }] }, (line) => lines.push(line));
    expect(out.effects).toEqual([]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("effects[0]");
  });
});
