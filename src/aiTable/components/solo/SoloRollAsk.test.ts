import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";

const dice = vi.hoisted(() => ({ faces: [] as number[] }));
vi.mock("@/lib/dice/dice", async (orig) => ({ ...(await orig<typeof import("@/lib/dice/dice")>()), rollDie: () => dice.faces.shift() ?? 1 }));

import SoloRollAsk from "./SoloRollAsk.vue";
import type { RollAsk } from "@/aiTable/lib/soloTypes";

const ask: RollAsk = { label: "Wisdom (Perception)", kind: "check", ability: "wis", skill: "perception" };
const card = (over: Record<string, unknown> = {}) => mount(SoloRollAsk, { props: { ask, bonus: 4, ...over } });
const button = (w: ReturnType<typeof card>, label: string) => w.findAll("button").find((b) => b.text() === label)!;

beforeEach(() => {
  dice.faces = [];
});

describe("SoloRollAsk", () => {
  it("shows the check, its bonus and nothing about a number to beat", () => {
    const w = card();
    expect(w.text()).toContain("Wisdom (Perception)");
    expect(w.text()).toContain("d20 + 4");
    expect(w.text()).not.toMatch(/DC|beat/i);
  });

  // Bug caught: the on-screen roll emitting a different count of dice than the mode, which the server refuses.
  it("rolls one die on screen, two with advantage", async () => {
    dice.faces = [9];
    const w = card();
    await button(w, "Roll it here").trigger("click");
    expect(w.emitted("roll")![0][0]).toEqual({ faces: [9], mode: "normal", bonus: 4, atTable: false });

    dice.faces = [9, 15];
    await button(w, "Advantage").trigger("click");
    await button(w, "Roll it here").trigger("click");
    expect(w.emitted("roll")![1][0]).toEqual({ faces: [9, 15], mode: "advantage", bonus: 4, atTable: false });
  });

  // Bug caught: a typed face sent as a screen roll (the sheet then claims the page rolled it), or two faces for a typed roll.
  it("sends the face typed at the table as one face, marked at the table", async () => {
    const w = card();
    await w.get("input").setValue(13);
    await button(w, "Use my roll").trigger("click");
    expect(w.emitted("roll")![0][0]).toEqual({ faces: [13], mode: "normal", bonus: 4, atTable: true });
  });

  // Bug caught: a face of 0 or 21 reaching the server because the button stayed live.
  it("does not accept a typed face outside 1 to 20", async () => {
    const w = card();
    for (const face of [0, 21]) {
      await w.get("input").setValue(face);
      expect(button(w, "Use my roll").attributes("disabled")).toBeDefined();
    }
    await w.get("input").setValue(20);
    expect(button(w, "Use my roll").attributes("disabled")).toBeUndefined();
  });

  // Bug caught: chosen advantage beating a condition's disadvantage, and the card not saying why.
  it("shows each reason, and cancels a chosen advantage against a disadvantage", async () => {
    dice.faces = [9];
    const w = card({ modes: ["disadvantage"], reasons: ["Disadvantage: Poisoned"] });
    expect(w.text()).toContain("Disadvantage: Poisoned");
    await button(w, "Advantage").trigger("click");
    await button(w, "Roll it here").trigger("click");
    expect(w.emitted("roll")![0][0]).toEqual({ faces: [9], mode: "normal", bonus: 4, atTable: false });
  });

  // Bug caught: a feature's advantage ignored because only a forced disadvantage was ever honoured.
  it("rolls two dice for a feature's advantage the player did not choose", async () => {
    dice.faces = [9, 15];
    const w = card({ modes: ["advantage"], reasons: ["Advantage: Keen Mind"] });
    await button(w, "Roll it here").trigger("click");
    expect(w.emitted("roll")![0][0]).toEqual({ faces: [9, 15], mode: "advantage", bonus: 4, atTable: false });
  });

  // Bug caught: a ticked offer that does not reach the roll (its advantage, its flat bonus), or one that does without a tick.
  it("folds a ticked offer into the mode and the bonus, and an unticked one into nothing", async () => {
    const offers = [{ id: "brave", label: "Brave: advantage against frightened", mode: "advantage" }, { id: "ring", label: "Ring: +2", modifier: 2 }];
    dice.faces = [9];
    const w = card({ offers });
    await button(w, "Roll it here").trigger("click");
    expect(w.emitted("roll")![0][0]).toEqual({ faces: [9], mode: "normal", bonus: 4, atTable: false });

    const boxes = w.findAll("input[type=checkbox]");
    expect(boxes).toHaveLength(2);
    await boxes[0].setValue(true);
    await boxes[1].setValue(true);
    expect(w.text()).toContain("d20 + 6");
    dice.faces = [9, 15];
    await button(w, "Roll it here").trigger("click");
    expect(w.emitted("roll")![1][0]).toEqual({ faces: [9, 15], mode: "advantage", bonus: 6, atTable: false });
  });

  // Bug caught: a card that sends only the combined mode, so a roll the page scores with the rest of the fight (the attack)
  // composes the same sources a second time. The raw pick and the ticks travel beside the answer.
  it("emits the player's own pick and the offers ticked, apart from the decided mode", async () => {
    dice.faces = [9];
    const w = card({ modes: ["disadvantage"], offers: [{ id: "ring", label: "Ring: +2", modifier: 2 }] });
    await button(w, "Advantage").trigger("click");
    await w.get("input[type=checkbox]").setValue(true);
    await button(w, "Roll it here").trigger("click");
    expect(w.emitted("roll")![0]).toEqual([{ faces: [9], mode: "normal", bonus: 6, atTable: false }, { chosen: "advantage", accepted: ["ring"] }]);
  });

  // Reliable Talent: the server totals max(kept, floor) + bonus, so the card must send the floor, and a ticked floor offer too.
  // Bug caught: the floor shown on the card but never sent, so the server totals the plain die.
  it("sends the floor with the roll, the highest of the sheet's and a ticked offer's", async () => {
    dice.faces = [3, 3];
    const w = card({ floor: 10, offers: [{ id: "lucky", label: "Lucky: at least 15", floor: 15 }] });
    await button(w, "Roll it here").trigger("click");
    expect(w.emitted("roll")![0][0]).toEqual({ faces: [3], mode: "normal", bonus: 4, atTable: false, floor: 10 });
    await w.get("input[type=checkbox]").setValue(true);
    await button(w, "Roll it here").trigger("click");
    expect(w.emitted("roll")![1][0]).toMatchObject({ floor: 15 });
  });

  // Bug caught: a roll the engine scores (the attack) getting a ticked bonus and a rolled die from the card as well, so
  // they are applied twice. The card only shows them, and the mode still counts the dice.
  it("only displays a ticked bonus and dice when the engine scores the roll, but still counts its advantage", async () => {
    dice.faces = [9, 15, 4];
    const w = card({ engineScored: true, offers: [{ id: "a", label: "A: advantage", mode: "advantage" }, { id: "b", label: "B: +2 and 1d4", modifier: 2, dice: "1d4" }] });
    for (const box of w.findAll("input[type=checkbox]")) await box.setValue(true);
    expect(w.text()).toContain("d20 + 6 + 1d4");
    await button(w, "Roll it here").trigger("click");
    expect(w.emitted("roll")![0]).toEqual([{ faces: [9, 15], mode: "advantage", bonus: 4, atTable: false }, { chosen: "normal", accepted: ["a", "b"] }]);
    expect(dice.faces).toEqual([4]);
  });

  // Bug caught: bonus dice shown on the card but never rolled, or sent as a separate field the server cannot score.
  it("rolls bonus dice on screen and sends them inside the bonus", async () => {
    dice.faces = [9, 3];
    const w = card({ dice: ["1d4"] });
    expect(w.text()).toContain("d20 + 4 + 1d4");
    await button(w, "Roll it here").trigger("click");
    expect(w.emitted("roll")![0][0]).toEqual({ faces: [9], mode: "normal", bonus: 7, atTable: false });
  });

  // Bug caught: rolling on a bonus that is not known yet (class rows still loading), which the sheet would score otherwise.
  it("cannot roll until the bonus is known, or while a turn runs", () => {
    for (const over of [{ bonus: null }, { busy: true }]) {
      const w = card(over);
      expect(button(w, "Roll it here").attributes("disabled")).toBeDefined();
    }
  });
});
