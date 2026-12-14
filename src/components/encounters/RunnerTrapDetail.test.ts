// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrapEntry } from "@/types/trap.types";
import RunnerTrapDetail from "./RunnerTrapDetail.vue";

const mocks = vi.hoisted(() => ({ promptRoll: vi.fn() }));
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll: mocks.promptRoll }) }));
vi.mock("@/composables/rules/useRuleset", async (orig) => ({ ...(await orig<object>()), useTableRuleset: () => ({ ruleset: ref("2014") }) }));

function trap(over: Partial<TrapEntry> = {}): TrapEntry {
  return { id: "t1", name: "Pit", trap_type: "mechanical", ...over } as unknown as TrapEntry;
}

function mountTrap(t: TrapEntry, chatSilent = false) {
  return mount(RunnerTrapDetail, { props: { trap: t, chatSilent }, global: { stubs: { DmNoteBox: true } } });
}

const rolled = { total: 14, label: "x", modifier: 0, breakdown: [{ val: 14 }], isCrit: false, isFumble: false };

describe("RunnerTrapDetail (#1437)", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    mocks.promptRoll.mockReset();
    mocks.promptRoll.mockResolvedValue(rolled);
  });

  // Bug: the trap's roll ignores the DM's Silent chat setting and posts to the table.
  it("fails if a trap roll ignores the DM's silent chat setting", async () => {
    const w = mountTrap(trap({ detection_dc: 12 }), true);
    await w.get("[data-testid=trap-check-detect]").trigger("click");
    expect(mocks.promptRoll).toHaveBeenCalledWith(expect.objectContaining({ silent: true, label: "Perception (Detection)", modifier: 0 }));
  });

  // Bug: gating the Attack button on a truthy bonus hides a +0 attack.
  it("fails if a +0 trap attack gets no Attack button, or rolls with the wrong modifier", async () => {
    const w = mountTrap(trap({ attack_bonus: 0 }));
    const btn = w.get("[data-testid=trap-check-attack]");
    expect(btn.text()).toContain("+0");
    await btn.trigger("click");
    expect(mocks.promptRoll).toHaveBeenCalledWith(expect.objectContaining({ modifier: 0, label: "Trap Attack" }));
  });

  // Bug: a save with a DC but no type (or a type but no DC) offers a button that rolls "undefined Save".
  it("fails if a save button shows without both a DC and a type", async () => {
    expect(mountTrap(trap({ save_dc: 14 })).text()).not.toContain("Save");
    const w = mountTrap(trap({ save_dc: 14, save_type: "DEX" } as Partial<TrapEntry>));
    await w.get("[data-testid=trap-check-save]").trigger("click");
    expect(mocks.promptRoll).toHaveBeenCalledWith(expect.objectContaining({ label: "DEX Save (Trap)" }));
  });

  // Bug: a damage entry with no dice ("see effect") gets a roll button that rolls nothing.
  it("fails if only the rollable damage entry offers a roll, and it rolls under the trap's name", async () => {
    const w = mountTrap(trap({ damage_entries: [{ dice: "2d6", type: "fire" }, { dice: "see below" }] } as Partial<TrapEntry>));
    const btns = w.findAll("[data-testid=trap-damage-roll]");
    expect(btns).toHaveLength(1);
    await btns[0].trigger("click");
    expect(mocks.promptRoll).toHaveBeenCalledWith(expect.objectContaining({ label: "Pit (2d6)" }));
  });

  // Bug: the roll's result never reaches the banner.
  it("fails if a finished roll does not show in the banner", async () => {
    const w = mountTrap(trap({ detection_dc: 12 }));
    expect(w.find(".roll-result-banner").exists()).toBe(false);
    await w.get("[data-testid=trap-check-detect]").trigger("click");
    await flushPromises();
    expect(w.find(".roll-result-banner").exists()).toBe(true);
  });

  // Bug: the close button does nothing, stranding the DM on the trap.
  it("fails if the close button does not close", async () => {
    const w = mountTrap(trap());
    await w.get("[data-testid=trap-detail-close]").trigger("click");
    expect(w.emitted("close")).toHaveLength(1);
  });
});
