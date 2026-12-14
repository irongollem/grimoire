import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import RollWithChip from "@/components/player/RollWithChip.vue";
import { nextRollMode, setNextRollMode } from "@/composables/dice/useNextRollMode";

const state = vi.hoisted(() => ({
  linked: "m1" as string | null,
  party: [] as unknown[],
  phone: false,
}));

vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ linkedPartyMemberId: state.linked }) }));
vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: ref(state.party) }) }));
vi.mock("@/composables/party/useCharacterRolls", () => ({
  useCharacterD20: () => ({ rolls: { creature: () => ({ conditions: [{ name: "Exhaustion", level: 1 }] }) } }),
}));
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: ref("2014") }) }));
vi.mock("@/composables/useBreakpoint", async (orig) => ({ ...(await orig<object>()), useBelow: () => ref(state.phone) }));

// A DM's ruling of advantage, as the sheet stores it (source "dm", a d20_mode effect).
const ruled = {
  id: "m1",
  active_effects: [{ id: "e1", source: "dm", ends: "next_roll", reason: "High ground", effects: [{ kind: "d20_mode", mode: "advantage", test: { roll: "any" } }] }],
};

function mountChip() {
  return mount(RollWithChip, { global: { stubs: { Teleport: true, MobileSheet: { props: ["open"], template: "<section data-testid='sheet'><div v-if='open'><slot /></div></section>" } } } });
}

describe("RollWithChip (#1437 t11)", () => {
  beforeEach(() => {
    setNextRollMode("normal");
    state.linked = "m1";
    state.party = [ruled];
    state.phone = false;
  });

  it("renders nothing without an active character", () => {
    // Bug caught: a player with no linked character got a pick that no roll of theirs would ever take.
    state.linked = null;
    expect(mountChip().find("[data-testid='roll-with-chip']").exists()).toBe(false);
  });

  it("shows the current pick on the chip", () => {
    setNextRollMode("disadvantage");
    expect(mountChip().text()).toContain("Disadvantage");
  });

  it("choosing in its popover sets the shared pick that every roll takes", async () => {
    // Bug caught: the chip kept a pick of its own, so the sheet's rows and the rolls never saw it.
    const w = mountChip();
    await w.get("[data-testid='roll-with-chip-button']").trigger("click");
    await vi.dynamicImportSettled();
    await flushPromises();
    const advantage = w.findAll("button").find((b) => b.text() === "Advantage");
    await advantage!.trigger("click");
    expect(nextRollMode.value).toBe("advantage");
    expect(w.get("[data-testid='roll-with-chip-button']").text()).toContain("Advantage");
  });

  it("hands the character's DM rulings to the body, so an opposing pick reads 'They cancel out'", async () => {
    // Bug caught: the chip mounted the control without the member's rulings, so the ruling was never named or cancelled.
    setNextRollMode("disadvantage");
    const w = mountChip();
    await w.get("[data-testid='roll-with-chip-button']").trigger("click");
    await vi.dynamicImportSettled();
    await flushPromises();
    const text = w.text();
    expect(text).toContain("Your DM gave you advantage on your next roll (High ground).");
    expect(text).toContain("They cancel out");
  });

  it("opens a sheet instead of a popover on a phone", async () => {
    state.phone = true;
    const w = mountChip();
    // Bug caught: the sheet mounted (and so loaded, script and stylesheet) on every cold player page before the chip was touched.
    await flushPromises();
    expect(w.find("[data-testid='sheet']").exists()).toBe(false);
    await w.get("[data-testid='roll-with-chip-button']").trigger("click");
    await vi.dynamicImportSettled();
    await flushPromises();
    expect(w.find("[data-testid='sheet']").exists()).toBe(true);
    expect(w.text()).toContain("Roll with");
    expect(w.find("[role='dialog']").exists()).toBe(false);
  });
});
