// @vitest-environment jsdom
import { enableAutoUnmount, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import RunnerCombatantRow from "./RunnerCombatantRow.vue";
import type { RunCombatant } from "@/types/encounter.types";

const mocks = vi.hoisted(() => ({ tempHp: undefined as unknown as { value: number } }));

vi.mock("@/stores/encounterRun", () => ({
  useEncounterRunStore: () => ({ started: true, round: 2, activeCombatant: null }),
}));
vi.mock("@/composables/party/useFormPortraits", () => ({
  useFormPortraits: () => () => ({ src: null, alt: "", focalPoint: null }),
}));
vi.mock("@/composables/encounters/useRunnerCombatant", () => ({
  useRunnerCombatant: () => ({
    wildshape: ref(undefined),
    displayHp: ref(10),
    displayMaxHp: ref(10),
    displayTempHp: mocks.tempHp,
    displayAc: ref("16"),
    factionColor: () => "#fff",
    revealTone: () => "neutral",
    revealBtnTitle: () => "Reveal",
    flashInfo: ref(null),
    clearFlash: vi.fn(),
    handleAdjustHp: vi.fn(),
    handleSetHp: vi.fn(),
    handleSetMaxHp: vi.fn(),
    quickAmount: ref(null),
    quickCritical: ref(false),
    canCrit: ref(false),
    quickDamage: vi.fn(),
    quickHeal: vi.fn(),
    quickTemp: vi.fn(),
    handleCycleReveal: vi.fn(),
  }),
}));

enableAutoUnmount(afterEach);

const brakka = { instance_id: "p1", type: "player", name: "Brakka", hp: 10, max_hp: 10, conditions: [] } as unknown as RunCombatant;
const stubs = {
  RunnerInitiativeField: true,
  RunnerRollStatus: true,
  RunnerStandInTag: true,
  RunnerConditionBadges: true,
  FocalImage: true,
};

function mountRow(tempHp: number) {
  mocks.tempHp = ref(tempHp);
  // Not selected: the quick panel, which also offers +Temp, is closed.
  return mount(RunnerCombatantRow, { props: { combatant: brakka, selectedId: null }, global: { stubs } });
}

describe("RunnerCombatantRow", () => {
  // The DM saw no temp HP in the tracker: it was shown only in the quick panel of a selected row.
  it("shows temporary hit points beside the HP of a row that is not selected", () => {
    expect(mountRow(5).find(".hp-cell").text()).toContain("+5");
  });

  it("shows no temporary hit points when there are none", () => {
    expect(mountRow(0).find(".hp-cell").text()).not.toContain("+0");
  });
});
