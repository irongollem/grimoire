import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import RestButtons from "./RestButtons.vue";
import { testRolls } from "@/test/characterRolls";
import type { PartyMember } from "@/types/party.types";

const calls = vi.hoisted(() => ({ log: [] as unknown[], restFails: false, errors: [] as unknown[], rolled: [] as unknown[], total: 12 }));

// The character's own save roll: the real engine over the member's rules, and a prompt that answers with `calls.total`.
vi.mock("@/composables/party/useRollsAtTheRoll", () => ({
  useRollsAtTheRoll: () => async (member: PartyMember, roll: (r: ReturnType<typeof testRolls>) => Promise<unknown>) => roll(testRolls(member)),
}));
vi.mock("@/composables/dice/usePromptedRoll", () => ({
  usePromptedRoll: () => ({ promptRoll: async (args: unknown) => { calls.rolled.push(args); return { total: calls.total }; } }),
}));
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: { value: "2014" } }) }));

vi.mock("@/composables/party/useParty", () => ({
  useUpdatePartyMember: () => ({ mutateAsync: async (arg: unknown) => { calls.log.push({ update: arg }); } }),
  useTakeSpellcastingRest: () => ({
    mutateAsync: async (arg: unknown) => {
      if (calls.restFails) throw new Error("Not that many hit dice left");
      calls.log.push({ rest: arg });
    },
  }),
}));
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ error: (m: unknown) => calls.errors.push(m), fromError: (e: Error) => e.message }),
}));

// The dialog is not under test: it confirms a short rest that rolled one die of class row c1 and healed 5.
const Dialog = defineComponent({
  emits: ["confirm", "close"],
  setup(_p, { emit }) {
    return () => h("button", { class: "confirm", onClick: () => emit("confirm", { current_hp: 15 }, { c1: 1 }) }, "confirm");
  },
});

function mountButtons(member: Partial<PartyMember> = {}) {
  return mount(RestButtons, {
    props: { member: { id: "pm1", rule_effects: [], saving_throw_proficiencies: [], ...member } as unknown as PartyMember },
    global: { stubs: { RestDialog: Dialog } },
  });
}

beforeEach(() => { calls.log = []; calls.errors = []; calls.restFails = false; calls.rolled = []; calls.total = 12; });

describe("RestButtons confirming a rest", () => {
  async function shortRest(w: ReturnType<typeof mountButtons>) {
    await w.find('button[aria-label="Rest"]').trigger("click");
    await w.find(".confirm").trigger("click");
    await new Promise((r) => setTimeout(r));
  }

  // Bug caught: the member was healed first, so a rest the server refused (a die not there) still healed.
  it("takes the rest first, with the dice rolled, then writes the healing", async () => {
    await shortRest(mountButtons());
    expect(calls.log).toEqual([
      { rest: { partyMemberId: "pm1", rest: "short", hitDice: { c1: 1 } } },
      { update: { id: "pm1", update: { current_hp: 15 } } },
    ]);
  });

  it("writes no healing, and says so, when the rest is refused", async () => {
    calls.restFails = true;
    await shortRest(mountButtons());
    expect(calls.log).toEqual([]);
    expect(calls.errors).toEqual(["Not that many hit dice left"]);
  });
});

describe("RestButtons after a rest, when a custom rule calls for a save", () => {
  const frozen: Partial<PartyMember> = {
    con: 14,
    saving_throw_proficiencies: [],
    rule_effects: [{
      rule_id: "r1", label: "Cold: Frozen", value: 3,
      effects: [{ kind: "prompt_save", trigger: "long_rest", ability: "con", on_fail: [{ kind: "note", text: "Gain a level of Exhaustion" }], dc: [{ kind: "flat", value: 10 }, { kind: "tracker" }] }],
    }],
  };
  async function rest(w: ReturnType<typeof mountButtons>, label: "Rest" | "Sleep") {
    await w.find(`button[aria-label="${label}"]`).trigger("click");
    await w.find(".confirm").trigger("click");
    await new Promise((r) => setTimeout(r));
  }
  const dialogText = () => document.body.textContent ?? "";

  // Bug caught: a rule's rest save defined and never asked, so the DC and the roll button never reached the player.
  it("lists the save with its DC and source, and what a failure does, after a long rest", async () => {
    const w = mountButtons(frozen);
    await rest(w, "Sleep");
    expect(dialogText()).toContain("This rest calls for a save");
    expect(dialogText()).toContain("Constitution save, DC 13, from Cold: Frozen");
    expect(dialogText()).toContain("On a failure: ");
    w.unmount();
  });

  // Bug caught: a long rest's save asked after a short rest, so a rule that checks "at a long rest" fired at every nap.
  it("asks nothing after a rest the rule does not name", async () => {
    document.body.innerHTML = "";
    const w = mountButtons(frozen);
    await rest(w, "Rest");
    expect(dialogText()).not.toContain("This rest calls for a save");
    w.unmount();
  });

  // Bug caught: the roll skipped the character's own save roll (its modifiers, modes), or never said whether it passed.
  it("rolls the save through the character's own roll and says whether it passed", async () => {
    const w = mountButtons(frozen);
    await rest(w, "Sleep");
    const roll = Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Roll");
    roll?.click();
    await new Promise((r) => setTimeout(r));
    expect(calls.rolled).toHaveLength(1);
    expect(calls.rolled[0]).toMatchObject({ counts: { 20: 1 }, modifier: 2 });
    expect(dialogText()).toContain("12: Failed");
    calls.total = 13;
    roll?.click();
    await new Promise((r) => setTimeout(r));
    expect(dialogText()).toContain("13: Passed");
    w.unmount();
  });
});
