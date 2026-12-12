import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

const dice = vi.hoisted(() => ({ faces: [] as number[], order: [] as string[] }));
vi.mock("@/lib/dice/dice", async (orig) => ({ ...(await orig<typeof import("@/lib/dice/dice")>()), rollDie: () => { dice.order.push("die"); return dice.faces.shift() ?? 1; } }));

const claims = vi.hoisted(() => ({ calls: [] as string[], lost: new Set<string>() }));
vi.mock("@/composables/party/useNextRollEffects", () => ({
  claimOneShots: async (oneShots: { claim: { effect: string } }[]) => {
    dice.order.push("claim");
    claims.calls.push(...oneShots.map((o) => o.claim.effect));
    return oneShots.filter((o) => !claims.lost.has(o.claim.effect));
  },
}));

import SoloRollAsk from "./SoloRollAsk.vue";
import { nextRollMode, setNextRollMode } from "@/composables/dice/useNextRollMode";
import type { RollAsk } from "@/aiTable/lib/soloTypes";

const ask: RollAsk = { label: "Wisdom (Perception)", kind: "check", ability: "wis", skill: "perception" };
const card = (over: Record<string, unknown> = {}) => mount(SoloRollAsk, { props: { ask, bonus: 4, ...over } });
const button = (w: ReturnType<typeof card>, label: string) => w.findAll("button").find((b) => b.text() === label)!;

beforeEach(() => {
  dice.faces = [];
  claims.calls = [];
  claims.lost.clear();
  dice.order = [];
  setNextRollMode("normal");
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
    await flushPromises();
    expect(w.emitted("roll")![0][0]).toEqual({ faces: [9], mode: "normal", bonus: 4, atTable: false });

    dice.faces = [9, 15];
    await button(w, "Advantage").trigger("click");
    await button(w, "Roll it here").trigger("click");
    await flushPromises();
    expect(w.emitted("roll")![1][0]).toEqual({ faces: [9, 15], mode: "advantage", bonus: 4, atTable: false });
  });

  // Bug caught: a typed face sent as a screen roll (the sheet then claims the page rolled it), or two faces for a typed roll.
  it("sends the face typed at the table as one face, marked at the table", async () => {
    const w = card();
    await w.get("input").setValue(13);
    await button(w, "Use my roll").trigger("click");
    await flushPromises();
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
    await flushPromises();
    expect(w.emitted("roll")![0][0]).toEqual({ faces: [9], mode: "normal", bonus: 4, atTable: false });
  });

  // Bug caught: a feature's advantage ignored because only a forced disadvantage was ever honoured.
  it("rolls two dice for a feature's advantage the player did not choose", async () => {
    dice.faces = [9, 15];
    const w = card({ modes: ["advantage"], reasons: ["Advantage: Keen Mind"] });
    await button(w, "Roll it here").trigger("click");
    await flushPromises();
    expect(w.emitted("roll")![0][0]).toEqual({ faces: [9, 15], mode: "advantage", bonus: 4, atTable: false });
  });

  // Bug caught: a ticked offer that does not reach the roll (its advantage, its flat bonus), or one that does without a tick.
  it("folds a ticked offer into the mode and the bonus, and an unticked one into nothing", async () => {
    const offers = [{ id: "brave", label: "Brave: advantage against frightened", mode: "advantage" }, { id: "ring", label: "Ring: +2", modifier: 2 }];
    dice.faces = [9];
    const w = card({ offers });
    await button(w, "Roll it here").trigger("click");
    await flushPromises();
    expect(w.emitted("roll")![0][0]).toEqual({ faces: [9], mode: "normal", bonus: 4, atTable: false });

    const boxes = w.findAll("input[type=checkbox]");
    expect(boxes).toHaveLength(2);
    await boxes[0].setValue(true);
    await boxes[1].setValue(true);
    expect(w.text()).toContain("d20 + 6");
    dice.faces = [9, 15];
    await button(w, "Roll it here").trigger("click");
    await flushPromises();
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
    await flushPromises();
    expect(w.emitted("roll")![0]).toEqual([{ faces: [9], mode: "normal", bonus: 6, atTable: false }, { chosen: "advantage", accepted: ["ring"], won: [] }]);
  });

  // Reliable Talent: the server totals max(kept, floor) + bonus, so the card must send the floor, and a ticked floor offer too.
  // Bug caught: the floor shown on the card but never sent, so the server totals the plain die.
  it("sends the floor with the roll, the highest of the sheet's and a ticked offer's", async () => {
    dice.faces = [3, 3];
    const w = card({ floor: 10, offers: [{ id: "lucky", label: "Lucky: at least 15", floor: 15 }] });
    await button(w, "Roll it here").trigger("click");
    await flushPromises();
    expect(w.emitted("roll")![0][0]).toEqual({ faces: [3], mode: "normal", bonus: 4, atTable: false, floor: 10 });
    await w.get("input[type=checkbox]").setValue(true);
    await button(w, "Roll it here").trigger("click");
    await flushPromises();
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
    await flushPromises();
    expect(w.emitted("roll")![0]).toEqual([{ faces: [9, 15], mode: "advantage", bonus: 4, atTable: false }, { chosen: "normal", accepted: ["a", "b"], won: [] }]);
    expect(dice.faces).toEqual([4]);
  });

  // Bug caught: bonus dice shown on the card but never rolled, or sent as a separate field the server cannot score.
  it("rolls bonus dice on screen and sends them inside the bonus", async () => {
    dice.faces = [3, 9]; // the bonus dice first: they are thrown before any ruling is claimed
    const w = card({ dice: ["1d4"] });
    expect(w.text()).toContain("d20 + 4 + 1d4");
    await button(w, "Roll it here").trigger("click");
    await flushPromises();
    expect(w.emitted("roll")![0][0]).toEqual({ faces: [9], mode: "normal", bonus: 7, atTable: false });
  });

  // Bug caught: rolling on a bonus that is not known yet (class rows still loading), which the sheet would score otherwise.
  it("cannot roll until the bonus is known, or while a turn runs", () => {
    for (const over of [{ bonus: null }, { busy: true }]) {
      const w = card(over);
      expect(button(w, "Roll it here").attributes("disabled")).toBeDefined();
    }
  });

  const ruling = (effect: string, mode: "advantage" | "disadvantage", reason = `${mode}: DM's ruling`) => ({ mode, reason, claim: { member: "mira", effect } });

  // Bug caught: the faces thrown before the ruling is claimed, so a lost claim leaves a roll made for a plan that no longer holds.
  it("claims a ruling before it throws any die, and throws two for a won advantage", async () => {
    dice.faces = [9, 15];
    const w = card({ oneShots: [ruling("r1", "advantage")] });
    await button(w, "Roll it here").trigger("click");
    await flushPromises();
    expect(dice.order).toEqual(["claim", "die", "die"]);
    expect(claims.calls).toEqual(["r1"]);
    expect(w.emitted("roll")![0]).toEqual([{ faces: [9, 15], mode: "advantage", bonus: 4, atTable: false }, { chosen: "normal", accepted: [], won: ["r1"] }]);
  });

  // Bug caught: a ruling someone else already spent still giving advantage; the roll then carries two dice for one claim.
  it("rolls straight with one die when the claim was lost, and names no won ruling", async () => {
    claims.lost.add("r1");
    dice.faces = [9, 15];
    const w = card({ oneShots: [ruling("r1", "advantage")] });
    expect(w.text()).toContain("advantage: DM's ruling");
    await button(w, "Roll it here").trigger("click");
    await flushPromises();
    expect(w.emitted("roll")![0]).toEqual([{ faces: [9], mode: "normal", bonus: 4, atTable: false }, { chosen: "normal", accepted: [], won: [] }]);
  });

  // Bug caught: a typed face sent in the mode the card showed before the claim, so a lost ruling still scores as advantage.
  it("decides a typed roll's mode after the claim as well", async () => {
    claims.lost.add("r1");
    const w = card({ oneShots: [ruling("r1", "disadvantage")] });
    await w.get("input").setValue(13);
    await button(w, "Use my roll").trigger("click");
    await flushPromises();
    expect(w.emitted("roll")![0][0]).toEqual({ faces: [13], mode: "normal", bonus: 4, atTable: true });
  });

  // Bug caught: the card keeping its own picker, so the pick set on the sheet or shell chip is not what the table rolls with.
  it("is the shared pick: setting it on the card changes it, and the roll takes it", async () => {
    dice.faces = [9, 15];
    const w = card();
    await button(w, "Advantage").trigger("click");
    expect(nextRollMode.value).toBe("advantage");
    setNextRollMode("disadvantage");
    await flushPromises();
    await button(w, "Roll it here").trigger("click");
    await flushPromises();
    expect(w.emitted("roll")![0][0]).toMatchObject({ mode: "disadvantage", faces: [9, 15] });
    expect(nextRollMode.value).toBe("normal");
  });

  // Bug caught: a pick consumed by a roll that never happened (a bonus the server would refuse), so the next roll silently loses it.
  it("gives the pick back when nothing was rolled", async () => {
    setNextRollMode("advantage");
    dice.faces = [9, 15];
    const w = card({ bonus: 100 });
    await button(w, "Roll it here").trigger("click");
    await flushPromises();
    expect(w.emitted("roll")).toBeUndefined();
    expect(nextRollMode.value).toBe("advantage");
  });

  // Bug caught: a DM's ruling claimed (and so spent on the server) by a roll that is then refused, so the ruling is gone for nothing.
  it("claims no ruling for a roll it will not send", async () => {
    dice.faces = [9, 15];
    const w = card({ bonus: 100, oneShots: [ruling("r1", "advantage")] });
    await button(w, "Roll it here").trigger("click");
    await flushPromises();
    expect(w.emitted("roll")).toBeUndefined();
    expect(claims.calls).toEqual([]);
  });

  // Bug caught: a pick of advantage beating a disadvantage ruling, or the card silently rolling one die with no word why.
  it("rolls straight against a disadvantage ruling the player's advantage meets, and says they cancel", async () => {
    dice.faces = [9, 15];
    setNextRollMode("advantage");
    const w = card({ oneShots: [ruling("r1", "disadvantage")] });
    expect(w.get("[data-testid=solo-roll-cancelled]").text()).toContain("cancel");
    await button(w, "Roll it here").trigger("click");
    await flushPromises();
    expect(w.emitted("roll")![0]).toEqual([{ faces: [9], mode: "normal", bonus: 4, atTable: false }, { chosen: "advantage", accepted: [], won: ["r1"] }]);
  });
});
