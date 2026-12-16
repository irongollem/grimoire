import { flushPromises, mount } from "@vue/test-utils";
import type { Directive } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PlayerCustomAttacks from "./PlayerCustomAttacks.vue";
import type { PartyMember } from "@/types/party.types";
import { testRolls } from "@/test/characterRolls";

const promptRoll = vi.fn();
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll }) }));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendRoll: vi.fn() }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: vi.fn() }) }));
vi.mock("@/composables/party/useParty", () => ({ useUpdatePartyMember: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: vi.fn() }) }));

const rollMode: Directive = {
  mounted(el, binding) {
    el.addEventListener("click", () => binding.value(null, new Event("click")));
  },
};

const attack = { id: "a1", name: "Tail Whip", attack_bonus: 5, damage: "1d6", damage_type: "bludgeoning" };
const member = { id: "m", name: "Wren", custom_attacks: [attack], conditions: [] } as unknown as PartyMember;

function mountAttacks(rolls = testRolls(member)) {
  return mount(PlayerCustomAttacks, { props: { member, rolls }, global: { directives: { "roll-mode": rollMode } } });
}
const click = async (w: ReturnType<typeof mountAttacks>) => {
  await w.findAll("button").find((b) => b.text().includes("Attack"))!.trigger("click");
  await flushPromises();
};

beforeEach(() => {
  promptRoll.mockReset();
  promptRoll.mockResolvedValue({ total: 15, modifier: 5, label: "Tail Whip · Attack", breakdown: [{ val: 10, dropped: false }], isCrit: false });
});

describe("PlayerCustomAttacks", () => {
  it("a poisoned character's custom attack goes to the prompt with the disadvantage", async () => {
    // PHB 2014 "Poisoned". Bug caught: a custom attack rolled from its bonus alone, conditions never asked.
    const poisoned = { ...member, conditions: [{ name: "Poisoned" }] } as unknown as PartyMember;
    await click(mountAttacks(testRolls(poisoned)));
    const args = promptRoll.mock.calls[0][0];
    expect(args).toMatchObject({ modifier: 5, label: "Tail Whip · Attack" });
    expect(args.modes).toEqual(["disadvantage"]);
  });

  it("states neither delivery nor weapon, so a delivery-bound effect is offered and not applied", async () => {
    // Bug caught: a custom attack of unknown shape stated as melee, applying a ranged-only or melee-only rule unasked.
    const meleeOnly = { feature: { id: "m", name: "Reach" }, mechanics: { passive: [{ kind: "d20_mode", mode: "advantage", test: { roll: "attack", delivery: "melee" } }] } };
    await click(mountAttacks(testRolls(member, { features: [meleeOnly] as never })));
    const args = promptRoll.mock.calls[0][0];
    expect(args.modes).toEqual([]);
    expect(args.offers).toHaveLength(1);
  });

  it("waits for the granted features before it rolls", async () => {
    // Bug caught: the attack scored before the features that join it have landed.
    let land!: () => void;
    const w = mountAttacks(testRolls(member, { settled: () => new Promise<void>((r) => { land = r; }) }));
    await click(w);
    expect(promptRoll).not.toHaveBeenCalled();
    land();
    await flushPromises();
    expect(promptRoll).toHaveBeenCalledTimes(1);
  });

  it("keeps the player's pick undecided beside the conditions", async () => {
    // Bug caught: the pick folded into a decided mode, so advantage over Poisoned read as plain advantage.
    const poisoned = { ...member, conditions: [{ name: "Poisoned" }] } as unknown as PartyMember;
    const w = mount(PlayerCustomAttacks, {
      props: { member: poisoned, rolls: testRolls(poisoned) },
      global: { directives: { "roll-mode": { mounted(el: HTMLElement, b: { value: (m: string, e: Event) => void }) { el.addEventListener("click", () => b.value("advantage", new Event("click"))); } } } },
    });
    await click(w as never);
    expect(promptRoll.mock.calls[0][0].modes).toEqual(["disadvantage", "advantage"]);
  });
});

describe("PlayerCustomAttacks compact", () => {
  it("draws nothing for a character with no custom attacks, so the Hearth's card gets no empty row", () => {
    const none = { ...member, custom_attacks: [] } as unknown as PartyMember;
    const w = mount(PlayerCustomAttacks, { props: { member: none, rolls: testRolls(none), density: "compact" } });
    expect(w.find("div").exists()).toBe(false);
  });
});
