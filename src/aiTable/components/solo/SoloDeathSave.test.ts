import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

const dice = vi.hoisted(() => ({ faces: [] as number[] }));
vi.mock("@/lib/dice/dice", async (orig) => ({ ...(await orig<typeof import("@/lib/dice/dice")>()), rollDie: () => dice.faces.shift() ?? 1 }));
const claims = vi.hoisted(() => ({ lost: new Set<string>() }));
vi.mock("@/composables/party/useNextRollEffects", () => ({
  claimOneShots: async (oneShots: { claim: { effect: string } }[]) => oneShots.filter((o) => !claims.lost.has(o.claim.effect)),
}));

import SoloDeathSave from "./SoloDeathSave.vue";
import type { CheckBonus } from "@/aiTable/lib/checkBonus";
import { nextRollMode, setNextRollMode } from "@/composables/dice/useNextRollMode";

const plain: CheckBonus = { bonus: 0, modes: [], reasons: [], offers: [], dice: [], floor: null, oneShots: [] };
const ruling = (mode: "advantage" | "disadvantage"): CheckBonus => ({ ...plain, oneShots: [{ mode, reason: `${mode}: DM's ruling`, claim: { member: "m", effect: "r1" } }] });
const mountIt = (props: { busy?: boolean; check?: CheckBonus | null } = {}) => mount(SoloDeathSave, { props: { round: 3, successes: 1, failures: 2, check: plain, ...props } });
const button = (w: ReturnType<typeof mountIt>, text: string) => w.findAll("button").find((b) => b.text() === text)!;

beforeEach(() => {
  dice.faces = [];
  claims.lost.clear();
  setNextRollMode("normal");
});

describe("SoloDeathSave", () => {
  // Bug caught: a die rolled at the table not marked as the player's own, or sent as a different number.
  it("takes the face the player typed, as rolled at the table", async () => {
    const w = mountIt();
    await w.get('input[type="number"]').setValue(14);
    await button(w, "Use my roll").trigger("click");
    await flushPromises();
    expect(w.emitted("rolled")).toEqual([[14, true]]);
  });

  // Bug caught: a typed 0 or 21 deciding whether a character lives.
  it.each([0, 21, 9.5])("does not take %s for a d20", async (face) => {
    const w = mountIt();
    await w.get('input[type="number"]').setValue(face);
    await button(w, "Use my roll").trigger("click");
    await w.get('input[type="number"]').trigger("keydown.enter");
    await flushPromises();
    expect(w.emitted("rolled")).toBeUndefined();
  });

  it("rolls a d20 on screen, not marked as rolled at the table", async () => {
    dice.faces = [12];
    const w = mountIt();
    await button(w, "Roll it here").trigger("click");
    await flushPromises();
    expect(w.emitted("rolled")).toEqual([[12, false]]);
  });

  // Bug caught: a second save rolled while the first is still being written, costing two failures for one turn.
  it("takes no roll while one is being applied", async () => {
    const w = mountIt({ busy: true });
    await button(w, "Roll it here").trigger("click");
    expect(w.emitted("rolled")).toBeUndefined();
  });

  // Bug caught: the death save ignoring a DM's ruling, or keeping the first die instead of the higher.
  it("throws two dice for a won advantage ruling and the higher one decides the save", async () => {
    dice.faces = [4, 17];
    const w = mountIt({ check: ruling("advantage") });
    await button(w, "Roll it here").trigger("click");
    await flushPromises();
    expect(w.emitted("rolled")).toEqual([[17, false]]);
  });

  // Bug caught: a ruling someone else spent still counting, so two dice are thrown and the better one saves a character it should not.
  it("throws one die when the claim was lost", async () => {
    claims.lost.add("r1");
    dice.faces = [4, 17];
    const w = mountIt({ check: ruling("advantage") });
    await button(w, "Roll it here").trigger("click");
    await flushPromises();
    expect(w.emitted("rolled")).toEqual([[4, false]]);
  });

  // Bug caught: the player's pick of disadvantage never reaching the death save, which has its own roll button.
  it("takes the pick and keeps the lower die", async () => {
    dice.faces = [15, 6];
    setNextRollMode("disadvantage");
    const w = mountIt();
    await button(w, "Roll it here").trigger("click");
    await flushPromises();
    expect(w.emitted("rolled")).toEqual([[6, false]]);
    expect(nextRollMode.value).toBe("normal");
  });
});
