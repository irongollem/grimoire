// @vitest-environment jsdom
import { enableAutoUnmount, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import RunnerCombatantCard from "./RunnerCombatantCard.vue";
import type { RunCombatant } from "@/types/encounter.types";

const beastArt = vi.hoisted(() => ({ byId: new Map<string, { image_url: string | null }>() }));
vi.mock("@/composables/monsters/useMonstersByIds", () => ({
  useMonstersByIds: () => ({ data: { value: beastArt.byId } }),
}));

const mocks = vi.hoisted(() => ({
  store: {
    started: false,
    round: 0,
    activeCombatant: null as unknown,
    tiedInstanceIds: new Set<string>(),
  },
  displayHp: undefined as unknown as { value: number },
  wildshape: undefined as unknown as { value: unknown },
  conditions: [] as { name: string }[],
  cycleReveal: vi.fn(),
}));

vi.mock("@/stores/encounterRun", () => ({ useEncounterRunStore: () => mocks.store }));
vi.mock("@/composables/encounters/useRunnerCombatant", () => ({
  useRunnerCombatant: () => ({
    wildshape: mocks.wildshape,
    displayHp: mocks.displayHp,
    displayMaxHp: ref(20),
    displayTempHp: ref(0),
    displayAc: ref("14"),
    factionColor: () => "#fff",
    revealTone: () => "neutral",
    revealBtnTitle: () => "Reveal",
    handleCycleReveal: mocks.cycleReveal,
  }),
}));
vi.mock("@/composables/encounters/useRunnerConditions", () => ({
  useRunnerConditions: () => ({
    displayConditions: ref(mocks.conditions),
    pcConcentration: ref(null),
  }),
}));

enableAutoUnmount(afterEach);

const goblin = { instance_id: "m1", type: "monster", name: "Goblin", initiative: 12, hp: 10, max_hp: 20 } as unknown as RunCombatant;
const stubs = {
  RunnerInitiativeField: { template: "<button class='init-field'>init</button>" },
  RunnerRollStatus: true,
  FocalImage: true,
};
const mountRow = (c: RunCombatant = goblin) => mount(RunnerCombatantCard, { props: { combatant: c }, global: { stubs } });

describe("RunnerCombatantCard (phone row)", () => {
  beforeEach(() => {
    mocks.store.started = false;
    mocks.store.round = 0;
    mocks.store.activeCombatant = null;
    mocks.store.tiedInstanceIds = new Set();
    mocks.displayHp = ref(10);
    mocks.wildshape = ref(undefined);
    mocks.conditions = [{ name: "Prone" }, { name: "Poisoned" }, { name: "Stunned" }];
    mocks.cycleReveal.mockReset();
  });

  it("opens the sheet with its own id when the row is tapped", async () => {
    const w = mountRow();
    await w.trigger("click");
    expect(w.emitted("open")).toEqual([["m1"]]);
  });

  // Bug caught: picking several on a phone opened the sheet for each one tapped.
  it("picks instead of opening while several are being picked", async () => {
    const w = mount(RunnerCombatantCard, { props: { combatant: goblin, selecting: true }, global: { stubs } });
    await w.trigger("click");
    expect(w.emitted("pick")).toHaveLength(1);
    expect(w.emitted("open")).toBeUndefined();
  });

  // The row is a role="button", and a keyboard user presses Space on a button.
  it("opens the sheet from the keyboard with Space as well as Enter", async () => {
    const w = mountRow();
    await w.trigger("keydown", { key: " " });
    await w.trigger("keydown", { key: "Enter" });
    expect(w.emitted("open")).toEqual([["m1"], ["m1"]]);
  });

  it("editing initiative does not open the sheet", async () => {
    const w = mountRow({ ...goblin, initiative: null } as RunCombatant);
    await w.find(".init-field").trigger("click");
    expect(w.emitted("open")).toBeUndefined();
  });

  it("cycling the reveal state does not open the sheet, and only monsters have one", async () => {
    const w = mountRow();
    await w.find(".reveal-btn").trigger("click");
    expect(mocks.cycleReveal).toHaveBeenCalledOnce();
    expect(w.emitted("open")).toBeUndefined();
    expect(mountRow({ ...goblin, type: "player" } as RunCombatant).find(".reveal-btn").exists()).toBe(false);
  });

  // #1437: a slow player's blank initiative must stay fillable from the phone list after the fight began.
  it("offers the initiative field while the value is blank, and a plain number once set", () => {
    mocks.store.started = true;
    mocks.store.round = 3;
    const blank = mountRow({ ...goblin, initiative: null } as RunCombatant);
    expect(blank.find(".init-field").exists()).toBe(true);
    expect(blank.find("[data-testid=row-init]").exists()).toBe(false);
    const set = mountRow();
    expect(set.find(".init-field").exists()).toBe(false);
    expect(set.get("[data-testid=row-init]").text()).toBe("12");
  });

  // The roll status sat inside a line that only existed in the lobby or when there was something else to say.
  it("has room for the roll status on a combatant with nothing else to report", () => {
    mocks.store.round = 2;
    mocks.conditions = [];
    const w = mount(RunnerCombatantCard, {
      props: { combatant: goblin },
      global: { stubs: { ...stubs, RunnerRollStatus: { template: "<span>Waiting for roll</span>" } } },
    });
    expect(w.get("[data-testid=row-detail]").text()).toContain("Waiting for roll");
  });

  it("marks the combatant whose turn it is", () => {
    mocks.store.started = true;
    mocks.store.activeCombatant = goblin;
    expect(mountRow().attributes("data-active")).toBeDefined();
    mocks.store.activeCombatant = { instance_id: "other" };
    expect(mountRow().attributes("data-active")).toBeUndefined();
  });

  it("flashes the HP change when the HP moves from elsewhere (the sheet, a player's own sheet)", async () => {
    const w = mountRow();
    expect(w.find(".damage-flash").exists()).toBe(false);
    mocks.displayHp.value = 4;
    await w.vm.$nextTick();
    expect(w.get(".damage-flash").text()).toBe("-6");
    expect(w.get(".damage-flash").classes()).toContain("is-damage");
  });

  it("does not flash when a druid wild-shapes and the shown HP swaps to the beast's pool (it flashed -17)", async () => {
    mocks.displayHp = ref(30);
    const w = mountRow({ ...goblin, type: "player" } as RunCombatant);
    mocks.wildshape.value = { beast_name: "Wolf", beast_hp: 13, beast_max_hp: 13 };
    mocks.displayHp.value = 13;
    await w.vm.$nextTick();
    expect(w.find(".damage-flash").exists()).toBe(false);

    mocks.displayHp.value = 8;
    await w.vm.$nextTick();
    expect(w.get(".damage-flash").text()).toBe("-5");
  });

  it("summarises conditions on the second line and dims the used reaction", () => {
    mocks.store.started = true;
    const w = mountRow({ ...goblin, reactionUsed: true } as RunCombatant);
    expect(w.get("[data-testid=row-detail]").text()).toContain("Prone · Poisoned · +1");
    expect(w.find(".mc-reaction").exists()).toBe(true);
  });
});
