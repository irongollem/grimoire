// @vitest-environment jsdom
import { enableAutoUnmount, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, ref } from "vue";
import type { RunCombatant } from "@/types/encounter.types";

const store = vi.hoisted(() => ({
  adjustHp: vi.fn(() => "ok"),
  setHp: vi.fn(),
  setMaxHp: vi.fn(),
  setTempHp: vi.fn(),
  toggleSurprised: vi.fn(),
  cycleRevealState: vi.fn(),
  factions: [] as unknown[],
  sortedCombatants: [] as unknown[],
  availableMonsters: [] as unknown[],
  round: 1,
}));

vi.mock("@/composables/party/useHpMax", async () => (await import("@/test/hpMaxFake")).hpMaxFake());
vi.mock("@/stores/encounterRun", () => ({ useEncounterRunStore: () => store }));
vi.mock("@/composables/party/useParty", async () => {
  const { ref: r } = await import("vue");
  return { useParty: () => ({ data: r([{ id: "pm", wildshape_state: null, current_hp: 0 }]) }) };
});
vi.mock("@/composables/encounters/useDiscoveredMonsters", () => ({ useAutoDiscoverMonsters: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/composables/party/useConcentration", () => ({ useConcentration: () => ({ concentrationAfterDamage: vi.fn() }) }));
vi.mock("@/composables/party/useArmorClass", () => ({ useArmorClass: () => ({ acFor: () => 10 }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ info: vi.fn() }) }));

enableAutoUnmount(afterEach);
beforeEach(() => {
  vi.clearAllMocks();
  store.round = 1;
});

const monster = (instance_id: string, extra: Partial<RunCombatant> = {}): RunCombatant =>
  ({ instance_id, type: "monster", name: instance_id, hp: 7, max_hp: 7, temp_hp: 0, conditions: [], ...extra }) as unknown as RunCombatant;

import CombatantQuickHp from "./CombatantQuickHp.vue";

const mountQuick = (c: RunCombatant) => mount(CombatantQuickHp, { props: { combatant: c } });
const button = (w: ReturnType<typeof mountQuick>, label: string) => w.findAll("button").find((b) => b.text() === label)!;

describe("CombatantQuickHp", () => {
  // Enter is Dmg, and the amount empties after the hit so a second Enter cannot hit twice.
  it("Enter deals the typed amount as damage and clears the field", async () => {
    const w = mountQuick(monster("goblin"));
    const input = w.get("input[aria-label='Amount']");
    await input.setValue("5");
    await input.trigger("keydown", { key: "Enter" });
    expect(store.adjustHp).toHaveBeenCalledWith("goblin", -5, { critical: false });
    expect((input.element as HTMLInputElement).value).toBe("");
    await input.trigger("keydown", { key: "Enter" });
    expect(store.adjustHp).toHaveBeenCalledTimes(1);
  });

  // An empty amount must not write a 0 hit (it would flash and, on a character at 0, count a failed death save).
  it("an empty amount dispatches nothing from any button", async () => {
    const w = mountQuick(monster("goblin"));
    for (const label of ["Dmg", "Heal", "+Temp"]) await button(w, label).trigger("click");
    expect(store.adjustHp).not.toHaveBeenCalled();
    expect(store.setTempHp).not.toHaveBeenCalled();
  });

  it("Heal and +Temp use the amount", async () => {
    const w = mountQuick(monster("goblin"));
    await w.get("input").setValue("4");
    await button(w, "Heal").trigger("click");
    expect(store.adjustHp).toHaveBeenCalledWith("goblin", 4);
    await w.get("input").setValue("3");
    await button(w, "+Temp").trigger("click");
    expect(store.setTempHp).toHaveBeenCalledWith("goblin", 3);
  });

  // Damage typed while looking at A must not land on B when the shown combatant changes.
  it("clears the amount when the combatant changes", async () => {
    const shown = ref(monster("goblin"));
    const w = mount({ components: { CombatantQuickHp }, setup: () => ({ shown }), template: "<CombatantQuickHp :combatant='shown' />" });
    await w.get("input").setValue("9");
    shown.value = monster("orc");
    await nextTick();
    await button(w as never, "Dmg").trigger("click");
    expect(store.adjustHp).not.toHaveBeenCalled();
    expect((w.get("input").element as HTMLInputElement).value).toBe("");
  });

  // Critical is offered, and doubles, only for a character at 0 HP.
  it("offers Critical hit only to a downed character, and passes it through", async () => {
    expect(mountQuick(monster("goblin")).text()).not.toContain("Critical hit");
    const w = mountQuick(monster("mira", { type: "player", party_member_id: "pm", hp: 0, max_hp: 20 }));
    expect(w.text()).toContain("Critical hit");
    await w.get("input[type=checkbox]").setValue(true);
    await w.get("input[aria-label='Amount']").setValue("3");
    await button(w, "Dmg").trigger("click");
    expect(store.adjustHp).toHaveBeenCalledWith("mira", -3, { critical: true });
  });
});
