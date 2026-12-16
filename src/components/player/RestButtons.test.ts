import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import RestButtons from "./RestButtons.vue";
import { testRolls } from "@/test/characterRolls";
import type { PartyMember } from "@/types/party.types";

const calls = vi.hoisted(() => ({ log: [] as unknown[], restFails: false, updateFails: false, savesFail: false, afterRest: null as null | (() => void), dialog: [{ c1: 1 }, 5] as unknown[], hpKnown: true, errors: [] as unknown[], rolled: [] as unknown[], total: 12, restResult: undefined as unknown }));

// The character's own save roll: the real engine over the member's rules, and a prompt that answers with `calls.total`.
vi.mock("@/composables/party/useRollsAtTheRoll", () => ({
  useRollsAtTheRoll: () => async (member: PartyMember, roll: (r: ReturnType<typeof testRolls>) => Promise<unknown>) => {
    if (calls.savesFail) throw new Error("connection dropped");
    return roll(testRolls(member));
  },
}));
vi.mock("@/composables/dice/usePromptedRoll", () => ({
  usePromptedRoll: () => ({ promptRoll: async (args: unknown) => { calls.rolled.push(args); return { total: calls.total }; } }),
}));
vi.mock("@/composables/party/useHpMax", async () => ({ HP_MAX_UNKNOWN: "not loaded", ...(await import("@/test/hpMaxFake")).hpMaxFake({ known: () => calls.hpKnown }) }));
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: { value: "2014" } }) }));

vi.mock("@/composables/party/useParty", () => ({
  useUpdatePartyMember: () => ({ mutateAsync: async (arg: unknown) => {
      if (calls.updateFails) throw new Error("offline");
      calls.log.push({ update: arg });
    } }),
  useTakeSpellcastingRest: () => ({
    mutateAsync: async (arg: unknown) => {
      if (calls.restFails) throw new Error("Not that many hit dice left");
      calls.log.push({ rest: arg });
      calls.afterRest?.();
      return calls.restResult;
    },
  }),
}));
vi.mock("@tanstack/vue-query", () => ({ useQueryClient: () => ({ getQueriesData: () => [] }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));
vi.mock("@/composables/rules/useOptionalRules", async () => ({ useOptionalRules: () => ({ data: { value: [] } }), isRuleEffectivelyEnabled: () => false }));
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ error: (m: unknown) => calls.errors.push(m), fromError: (e: Error) => e.message }),
}));

// The dialog is not under test: it confirms what `calls.dialog` says, by default a rest that rolled one die of class row c1 for 5.
const Dialog = defineComponent({
  props: { recharged: { type: Array, default: () => [] }, mode: { type: String, default: null } },
  emits: ["confirm", "close", "doneRecharged"],
  setup(p, { emit }) {
    return () => (p.mode ? h("button", { class: "confirm", onClick: () => emit("confirm", ...calls.dialog) }, "confirm") : null);
  },
});

function mountButtons(member: Partial<PartyMember> = {}) {
  return mount(RestButtons, {
    props: { member: { id: "pm1", rule_effects: [], saving_throw_proficiencies: [], max_hp: 30, current_hp: 10, conditions: [], rest_called: null, ...member } as unknown as PartyMember },
    global: { stubs: { RestDialog: Dialog } },
  });
}

beforeEach(() => { calls.updateFails = false; calls.savesFail = false; calls.afterRest = null; calls.hpKnown = true; calls.dialog = [{ c1: 1 }, 5]; calls.log = []; calls.errors = []; calls.restFails = false; calls.rolled = []; calls.total = 12; calls.restResult = undefined; });

describe("RestButtons confirming a rest", () => {
  async function shortRest(w: ReturnType<typeof mountButtons>) {
    await w.find('button[aria-label="Short rest"]').trigger("click");
    await w.find(".confirm").trigger("click");
    await new Promise((r) => setTimeout(r));
  }

  // Bug caught: the member was healed first, so a rest the server refused (a die not there) still healed.
  it("takes the rest first, with the dice rolled, then writes the healing", async () => {
    await shortRest(mountButtons());
    expect(calls.log).toEqual([
      { rest: { partyMemberId: "pm1", rest: "short", hitDice: { c1: 1 }, onlyIfCalled: false } },
      { update: { id: "pm1", update: { wildshapes_used: 0, current_hp: 15 } } },
    ]);
  });

  it("writes no healing, and says so, when the rest is refused", async () => {
    calls.restFails = true;
    await shortRest(mountButtons());
    expect(calls.log).toEqual([]);
    expect(calls.errors).toEqual(["Not that many hit dice left"]);
  });

  const written = () => calls.log.find((l): l is { update: { update: Record<string, unknown> } } => typeof l === "object" && l !== null && "update" in l)?.update.update;

  // Bug caught: the number worked out from the character as it was before the rest, so a tracker that moved left it too low or too high.
  it("heals to the maximum the rest leaves, not the one before it", async () => {
    calls.dialog = [{}, "full"];
    const w = mountButtons({ conditions: [{ name: "Exhaustion", level: 4 }] as never });
    calls.afterRest = () => { void w.setProps({ member: { ...w.props("member"), conditions: [] } as unknown as PartyMember }); };
    await shortRest(w);
    expect(written()).toMatchObject({ current_hp: 30 });
  });

  // Bug caught: a long rest healing to the maximum from before it eased Exhaustion, or past the one it leaves.
  it("writes the maximum the character has once Exhaustion has eased", async () => {
    calls.dialog = [{}, "full"];
    const w = mountButtons({ conditions: [{ name: "Exhaustion", level: 5 }] as never });
    await w.find('button[aria-label="Long rest"]').trigger("click");
    await w.find(".confirm").trigger("click");
    await flushPromises();
    expect(written()).toMatchObject({ current_hp: 15, conditions: [expect.objectContaining({ level: 4 })] });
  });

  it("never heals a short rest past the maximum, and writes no hit points when nothing was healed", async () => {
    calls.dialog = [{ c1: 1 }, 50];
    await shortRest(mountButtons());
    expect(written()).toMatchObject({ current_hp: 30 });
    calls.log = [];
    calls.dialog = [{}, 0];
    await shortRest(mountButtons());
    expect(written()).toEqual({ wildshapes_used: 0 });
  });

  it("writes nothing from a maximum that is not known, and says the rest is done", async () => {
    calls.hpKnown = false;
    await shortRest(mountButtons());
    expect(written()).toBeUndefined();
    expect(String(calls.errors[0])).toContain("The rest is done");
  });

  // Bug caught: a rest that had been taken reported as not finished, so it was taken again and every tracker ticked twice.
  it("says the rest is done when what follows it fails", async () => {
    calls.updateFails = true;
    calls.savesFail = true;
    await shortRest(mountButtons());
    expect(calls.errors).toHaveLength(2);
    for (const e of calls.errors) expect(String(e)).toContain("The rest is done");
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
  async function rest(w: ReturnType<typeof mountButtons>, label: "Short rest" | "Long rest") {
    await w.find(`button[aria-label="${label}"]`).trigger("click");
    await w.find(".confirm").trigger("click");
    await new Promise((r) => setTimeout(r));
  }
  const dialogText = () => document.body.textContent ?? "";

  // Bug caught: a rule's rest save defined and never asked, so the DC and the roll button never reached the player.
  it("lists the save with its DC and source, and what a failure does, after a long rest", async () => {
    const w = mountButtons(frozen);
    await rest(w, "Long rest");
    expect(dialogText()).toContain("This rest calls for a save");
    expect(dialogText()).toContain("Constitution save, DC 13, from Cold: Frozen");
    expect(dialogText()).toContain("On a failure: ");
    w.unmount();
  });

  // Bug caught: a long rest's save asked after a short rest, so a rule that checks "at a long rest" fired at every nap.
  it("asks nothing after a rest the rule does not name", async () => {
    document.body.innerHTML = "";
    const w = mountButtons(frozen);
    await rest(w, "Short rest");
    expect(dialogText()).not.toContain("This rest calls for a save");
    w.unmount();
  });

  // Bug caught: the roll skipped the character's own save roll (its modifiers, modes), or never said whether it passed.
  it("rolls the save through the character's own roll and says whether it passed", async () => {
    const w = mountButtons(frozen);
    await rest(w, "Long rest");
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

// Bug caught: the server's `items_recharged` dropped on the floor, so the dialog never hears what a rest gave back.
// Bug caught: the DM's call shown on the sheet with a button that opens nothing, or the other rest.
describe("RestButtons with a rest the DM called", () => {
  it("opens the dialog in the called mode and takes that rest", async () => {
    const w = mountButtons({ rest_called: "long" });
    await w.findAll("button").find((b) => b.text() === "Take long rest")?.trigger("click");
    await w.find(".confirm").trigger("click");
    await flushPromises();
    expect(calls.log[0]).toMatchObject({ rest: { rest: "long", onlyIfCalled: true } });
  });

  // Bug caught: the sheet's dialog still open after the DM took the rest, so confirming rested the hero twice.
  it("closes the dialog when the call it answers clears", async () => {
    const w = mountButtons({ rest_called: "short" });
    await w.findAll("button").find((b) => b.text() === "Take short rest")?.trigger("click");
    expect(w.find(".confirm").exists()).toBe(true);
    await w.setProps({ member: { ...w.props("member"), rest_called: null } });
    expect(w.find(".confirm").exists()).toBe(false);
  });

  // Bug caught: a dead hero invited to rest, which would bring it back.
  it("offers a dead hero no called rest", () => {
    const w = mountButtons({ rest_called: "short", current_hp: 0, death_save_failures: 3 });
    expect(w.text()).not.toContain("Your DM called");
  });
});

describe("RestButtons handing on what the rest recharged", () => {
  it("passes the items the rest recharged to the dialog, and clears them when read", async () => {
    calls.restResult = { items_recharged: [{ id: "i1", name: "Wand", regained: 4, left: 6, max: 7 }, { id: 5 }] };
    const w = mountButtons();
    await w.find('button[aria-label="Short rest"]').trigger("click");
    await w.find(".confirm").trigger("click");
    await flushPromises();
    const dialog = w.findComponent(Dialog);
    expect(dialog.props("recharged")).toEqual([{ id: "i1", name: "Wand", regained: 4, left: 6, max: 7 }]);
    dialog.vm.$emit("doneRecharged");
    await flushPromises();
    expect(dialog.props("recharged")).toEqual([]);
  });
});
