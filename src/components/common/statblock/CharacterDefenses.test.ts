import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import type { DefenseGrant } from "@/rules/fight/creatureDefenses";
import CharacterDefenses from "./CharacterDefenses.vue";

const fire = (label: string): DefenseGrant => ({ level: "resistance", defense: { types: ["fire"] }, source: { kind: "feature", id: label, label } });

describe("CharacterDefenses", () => {
  // Bug caught: an empty "Defenses" label drawn on every character that has none.
  it("draws nothing for a character with no defenses", () => {
    expect(mount(CharacterDefenses, { props: { grants: [] } }).find("[data-defenses]").exists()).toBe(false);
  });

  // Bug caught: the source was not shown anywhere, so a player could not tell which trait or item to thank (or to take off).
  it("lists each kind, and names the sources of an item in its title", () => {
    const grants: DefenseGrant[] = [fire("Hellish Resistance"), fire("Ring of Fire Resistance"), { level: "condition_immunity", condition: "Poisoned", source: { kind: "condition", id: "petrified", label: "Petrified" } }];
    const w = mount(CharacterDefenses, { props: { grants } });
    expect(w.find('[data-defense-line="resistance"]').text()).toContain("Resistances");
    expect(w.find('[data-defense-line="resistance"] [data-defense-item]').text()).toBe("fire");
    expect(w.find('[data-defense-line="condition_immunity"] [data-defense-item]').text()).toBe("poisoned");
    expect(w.findAll("[data-defense-item]")[0]?.attributes("title")).toBe("From Hellish Resistance, Ring of Fire Resistance");
  });
});
