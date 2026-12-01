import { describe, expect, it } from "vitest";
import { initiativePromptArgs } from "./initiativePrompt";

const goblin = (conditions: { name: string }[]) => ({ dex_mod: 2, conditions }) as never;

describe("initiativePromptArgs", () => {
  // Bug caught: the runner folding the condition into a decided mode, so the prompt could not cancel it against the player's pick.
  it("hands a poisoned goblin's disadvantage over undecided, with the reason", () => {
    const args = initiativePromptArgs(goblin([{ name: "Poisoned" }]), "2014");
    expect(args.modes).toEqual(["disadvantage"]);
    expect(args.modifier).toBe(2);
    expect(args.reasons.join(" ")).toContain("Poisoned");
  });

  it("asks nothing of a creature with no conditions", () => {
    expect(initiativePromptArgs(goblin([]), "2014")).toMatchObject({ modes: [], modifier: 2 });
  });

  // Bug caught: a surprised creature rolling straight under the 2024 rules.
  it("gives a surprised 2024 creature disadvantage and a 2014 one none", () => {
    const surprised = { dex_mod: 0, conditions: [], surprised: true } as never;
    expect(initiativePromptArgs(surprised, "2024").modes).toEqual(["disadvantage"]);
    expect(initiativePromptArgs(surprised, "2014").modes).toEqual([]);
  });

  // Bug caught: the runner's initiative ignoring a character's features, so Feral Instinct's advantage never reached the roll.
  const feralInstinct = { feature: { id: "fi", name: "Feral Instinct" }, classLevel: 7, mechanics: { passive: [{ kind: "d20_mode", test: { roll: "initiative" }, mode: "advantage" }] } };

  it("hands a character's feature advantage on initiative over, with its reason", () => {
    const args = initiativePromptArgs(goblin([]), "2014", { features: [feralInstinct] as never });
    expect(args.modes).toEqual(["advantage"]);
    expect(args.reasons.join(" ")).toContain("Feral Instinct");
  });

  it("cancels the feature's advantage against Poisoned instead of deciding it", () => {
    const args = initiativePromptArgs(goblin([{ name: "Poisoned" }]), "2014", { features: [feralInstinct] as never });
    expect([...args.modes].sort()).toEqual(["advantage", "disadvantage"]);
  });
});

describe("initiativePromptArgs toggles", () => {
  const quick = { feature: { id: "q", name: "Quick" }, mechanics: { passive: [{ kind: "d20_mode", test: { roll: "initiative" }, mode: "advantage", when: { toggle: "quick" } }] } };
  // Bug caught: the runner's extras carrying features but not the switched-on toggles, so a toggled initiative feature never applied.
  it("hands over a toggled feature's advantage only while its toggle is on", () => {
    expect(initiativePromptArgs(goblin([]), "2014", { features: [quick] as never, toggles: ["quick"] }).modes).toEqual(["advantage"]);
    expect(initiativePromptArgs(goblin([]), "2014", { features: [quick] as never, toggles: [] }).modes).toEqual([]);
  });
});

describe("initiativePromptArgs and the fight's applied events", () => {
  const held = (effects: unknown[]) => ({ dex_mod: 2, conditions: [], fight_effects: [{ id: "fog:0", label: "Dazing fog", shown: true, effects }] }) as never;

  // Bug caught: a creature under an event's disadvantage on initiative rolling it straight, since no sheet and no extras know the event.
  it("hands an event's disadvantage on initiative over, undecided, with the event's name", () => {
    const args = initiativePromptArgs(held([{ kind: "d20_mode", test: { roll: "initiative" }, mode: "disadvantage" }]), "2014");
    expect(args.modes).toEqual(["disadvantage"]);
    expect(args.reasons.join(" ")).toContain("Dazing fog");
  });
});

