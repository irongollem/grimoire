import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref } from "vue";
import HearthRestCard from "./HearthRestCard.vue";
import { testRolls } from "@/test/characterRolls";
import type { PartyMember } from "@/types/party.types";

const calls = vi.hoisted(() => ({
  log: [] as unknown[], errors: [] as unknown[], restFails: null as null | string, rows: [] as unknown[], slow: false,
  hold: null as null | Promise<void>, result: undefined as unknown, loaded: true,
}));

vi.mock("@/composables/party/useParty", () => ({
  useUpdatePartyMember: () => ({ mutateAsync: async (arg: unknown) => { calls.log.push({ update: arg }); } }),
  useTakeSpellcastingRest: () => ({
    mutateAsync: async (arg: unknown) => {
      if (calls.hold) await calls.hold;
      if (calls.restFails) throw new Error(calls.restFails);
      calls.log.push({ rest: arg });
      return calls.result;
    },
  }),
}));
vi.mock("@/composables/party/useCharacterClasses", () => ({ useCharacterClasses: () => ({ data: ref(calls.rows) }) }));
vi.mock("@/composables/party/useClassHitDice", () => ({
  useClassHitDice: () => ({ hitDieOf: (row: { class_name: string }) => (row.class_name === "Fighter" ? 10 : 6) }),
}));
vi.mock("@/composables/features/useGrantedClassFeatures", () => ({
  useMemberGrants: () => ({
    granted: ref(calls.loaded
      ? [{ mechanics: { uses: { key: "second_wind", label: "Second Wind" } } }, { mechanics: { uses: { key: "action_surge", label: "Action Surge" } } }]
      : undefined),
  }),
}));
vi.mock("@/composables/party/useCharacterSpells", () => ({ useCharacterSpells: () => ({ data: ref([]) }) }));
vi.mock("@/composables/party/useHpMax", async () => ({ HP_MAX_UNKNOWN: "not loaded", ...(await import("@/test/hpMaxFake")).hpMaxFake() }));
vi.mock("@/composables/rules/useOptionalRules", async () => {
  const { computed } = await import("vue");
  return {
    useOptionalRules: () => ({ data: { value: [] } }),
    isRuleEffectivelyEnabled: () => calls.slow,
    useIsRuleEnabled: () => computed(() => calls.slow),
  };
});
vi.mock("@/composables/party/useRollsAtTheRoll", () => ({
  useRollsAtTheRoll: () => async (member: PartyMember, roll: (r: ReturnType<typeof testRolls>) => Promise<unknown>) => roll(testRolls(member)),
}));
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll: async () => ({ total: 5 }) }) }));
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: { value: "2014" } }) }));
vi.mock("@tanstack/vue-query", () => ({ useQueryClient: () => ({ getQueriesData: () => [] }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: (m: unknown) => calls.errors.push(m), fromError: (e: Error) => e.message }) }));

const Dialog = defineComponent({
  props: { mode: { type: String, default: null }, recharged: { type: Array, default: () => [] } },
  emits: ["confirm", "close", "doneRecharged"],
  setup(p, { emit }) {
    return () => (p.mode ? h("button", { class: "confirm", "data-mode": p.mode, onClick: () => emit("confirm", { c1: 1 }, 5) }, "confirm") : null);
  },
});

const fighter = (levels = 3, hit_dice_used = 0) => ({ id: "c1", class_name: "Fighter", levels, hit_dice_used });
const hero = (over: Record<string, unknown> = {}) =>
  ({
    id: "pm1", ruleset: "2014", rest_called: "short", rule_effects: [], saving_throw_proficiencies: [], max_hp: 30, current_hp: 10, conditions: [],
    wildshapes_used: 0, wildshape_state: null, spell_slots: [], death_save_successes: 0, death_save_failures: 0,
    resources_used: { action_surge: { used: 1, rest: "short" }, second_wind: { used: 1, rest: "short" } }, ...over,
  }) as unknown as PartyMember;

const card = (over: Record<string, unknown> = {}) =>
  mount(HearthRestCard, { props: { member: hero(over) }, global: { stubs: { RestDialog: Dialog } } });
const button = (w: ReturnType<typeof card>, label: string) => w.findAll("button").find((b) => b.text() === label);

beforeEach(() => {
  calls.log = []; calls.errors = []; calls.restFails = null; calls.rows = [fighter()]; calls.slow = false; calls.hold = null; calls.result = undefined; calls.loaded = true;
});

describe("HearthRestCard", () => {
  // Bug caught: the card on the Hearth with no rest called, or offering a dead hero a rest that brings it back.
  it("shows nothing without a call or for a dead hero", () => {
    expect(card({ rest_called: null }).text()).toBe("");
    expect(card({ current_hp: 0, death_save_failures: 3 }).text()).toBe("");
  });

  // The frame's own words (Hearth.dc.html): what comes back and the hit dice.
  it("says what a short rest gives back and the hit dice left", () => {
    const text = card().text();
    expect(text).toContain("The DM calls a short rest");
    expect(text).toContain("Second Wind and Action Surge come back. You have 3 hit dice (d10).");
  });

  // Bug caught: a multiclass hero's two die sizes read as one, or spent dice counted.
  it("counts the dice left by size", () => {
    calls.rows = [fighter(3, 1), { id: "c2", class_name: "Wizard", levels: 1, hit_dice_used: 0 }];
    expect(card().text()).toContain("You have 3 hit dice (2 d10, 1 d6).");
  });

  // Bug caught: a class with every die spent still listed, as "0 d6".
  it("leaves a spent die size out", () => {
    calls.rows = [fighter(3), { id: "c2", class_name: "Wizard", levels: 1, hit_dice_used: 1 }];
    expect(card().text()).toContain("You have 3 hit dice (d10).");
  });

  // Bug caught: "Nothing to recover" said, or pools named by their keys, before the features have loaded.
  it("claims nothing before what it reads has loaded", () => {
    calls.loaded = false;
    const text = card().text();
    expect(text).not.toContain("Nothing to recover");
    expect(text).not.toContain("come back");
    expect(text).toContain("You have 3 hit dice (d10).");
    expect(card({ rest_called: "long" }).findAll("li")).toHaveLength(0);
  });

  // Bug caught: the recharged items lost because the call, and with it the card, has already cleared.
  it("still lists the recharged items after the call has cleared", async () => {
    calls.result = { items_recharged: [{ id: "i1", name: "Wand", regained: 4, left: 6, max: 7 }] };
    const w = card();
    await button(w, "Done resting")?.trigger("click");
    await flushPromises();
    await w.setProps({ member: hero({ rest_called: null }) });
    expect(w.findComponent(Dialog).exists()).toBe(true);
    expect(w.findComponent(Dialog).props("recharged")).toHaveLength(1);
  });

  // Bug caught: an empty rest promising something, or offering a die that is not there.
  it("says there is nothing to recover and offers no die when none is left", () => {
    calls.rows = [fighter(3, 3)];
    const w = card({ resources_used: {} });
    expect(w.text()).toContain("Nothing to recover. You have no hit dice left.");
    expect(button(w, "Spend a hit die")).toBeUndefined();
    expect(button(w, "Done resting")).toBeDefined();
  });

  // Bug caught: the dialog opened in the wrong mode, or the take not tied to the DM's call.
  it("spends a hit die through the dialog, answering the call", async () => {
    const w = card();
    await button(w, "Spend a hit die")?.trigger("click");
    expect(w.find(".confirm").attributes("data-mode")).toBe("short");
    await w.find(".confirm").trigger("click");
    await flushPromises();
    expect(calls.log[0]).toEqual({ rest: { partyMemberId: "pm1", rest: "short", hitDice: { c1: 1 }, onlyIfCalled: true } });
  });

  // Bug caught: Done resting spending dice, or taking the rest even when the DM had taken it.
  it("takes the called rest without dice", async () => {
    const w = card();
    await button(w, "Done resting")?.trigger("click");
    await flushPromises();
    expect(calls.log[0]).toEqual({ rest: { partyMemberId: "pm1", rest: "short", hitDice: {}, onlyIfCalled: true } });
  });

  // Bug caught: a second tap taking the rest again while the first is on its way.
  it("disables its buttons while the rest is pending", async () => {
    let release = () => {};
    calls.hold = new Promise<void>((r) => { release = r; });
    const w = card();
    await button(w, "Done resting")?.trigger("click");
    for (const b of w.findAll("button")) expect(b.attributes("disabled")).toBeDefined();
    release();
    await flushPromises();
  });

  // Bug caught: a refused rest (someone else answered) failing without a word.
  it("says why when the rest is refused", async () => {
    calls.restFails = "That rest was already taken or cancelled";
    const w = card();
    await button(w, "Done resting")?.trigger("click");
    await flushPromises();
    expect(calls.errors).toEqual(["That rest was already taken or cancelled"]);
    expect(calls.log).toEqual([]);
  });

  // PHB: a long rest spends no hit dice, unless the table plays Slow Natural Healing.
  it("offers a hit die on a long rest only under Slow Natural Healing", () => {
    expect(button(card({ rest_called: "long" }), "Spend a hit die")).toBeUndefined();
    calls.slow = true;
    expect(button(card({ rest_called: "long" }), "Spend a hit die")).toBeDefined();
  });

  // Bug caught: the long rest's card leaving out what it restores.
  it("lists what a long rest gives back", () => {
    const lines = card({ rest_called: "long" }).findAll("li").map((li) => li.text());
    expect(lines).toEqual(["✓ Full HP restored", "✓ All class resources restored"]);
  });

  // Bug caught: the card's own disappearing (the call clears) taking the rest's saves dialog with it.
  it("still asks the rest's saves after the call has cleared", async () => {
    document.body.innerHTML = "";
    const frozen = {
      rest_called: "long", con: 14,
      rule_effects: [{
        rule_id: "r1", label: "Cold: Frozen", value: 3,
        effects: [{ kind: "prompt_save", trigger: "long_rest", ability: "con", on_fail: [{ kind: "note", text: "Exhaustion" }], dc: [{ kind: "flat", value: 10 }] }],
      }],
    };
    const w = card(frozen);
    await button(w, "Done resting")?.trigger("click");
    await w.setProps({ member: hero({ ...frozen, rest_called: null }) });
    await flushPromises();
    expect(document.body.textContent).toContain("This rest calls for a save");
    w.unmount();
  });
});
