import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref } from "vue";
import { createPinia, setActivePinia } from "pinia";
import PartyBar from "./PartyBar.vue";
import { TEST_RUN } from "@/composables/encounters/useTestRun";
import type { PartyMember } from "@/types/party.types";

const mocks = vi.hoisted(() => ({
  party: [] as unknown[],
  rules: {} as Record<string, boolean>,
  takeRest: vi.fn(),
  update: vi.fn(),
}));

vi.mock("@/composables/party/useActiveParty", () => ({ useActiveParty: () => ({ data: ref(mocks.party), isError: ref(false), refetch: vi.fn() }) }));
vi.mock("@/composables/party/useParty", () => ({
  useParty: () => ({ data: ref(mocks.party) }),
  useUpdatePartyMember: () => ({ mutateAsync: mocks.update }),
}));
vi.mock("@/composables/party/useTakeRest", () => ({ useTakeRest: () => ({ takeRest: mocks.takeRest }) }));
vi.mock("@/composables/party/useRestSaves", () => ({ useRestSaves: () => ({ promptsFor: () => Promise.resolve([]), rollSave: vi.fn() }) }));
vi.mock("@/composables/party/useHpMax", () => ({ HP_MAX_UNKNOWN: "unknown", useHpMax: () => ({ readyToWrite: () => Promise.resolve(true) }) }));
vi.mock("@/composables/rules/useOptionalRules", () => ({
  useIsRuleEnabled: (key: string) => ref(mocks.rules[key] === true),
  useOptionalRules: () => ({ data: ref([]), suspense: vi.fn() }),
  isRuleEffectivelyEnabled: () => false,
}));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), fromError: String }) }));

const hero = (name: string, over: Partial<PartyMember> = {}) =>
  ({ id: name, name, current_hp: 5, death_save_successes: 0, death_save_failures: 0, rest_called: null, spell_slots: [], ...over }) as PartyMember;

// The sheet's own dialog: it confirms one die of class row c1 for 5.
const RestDialogStub = defineComponent({
  props: { member: { type: Object, required: true }, mode: { type: String, default: null } },
  emits: ["confirm", "close"],
  setup(props, { emit }) {
    return () => h("button", { class: "confirm", onClick: () => emit("confirm", { c1: 1 }, 5) }, `${(props.member as PartyMember).name} ${props.mode}`);
  },
});

function mountBar(options: { selectedIds?: string[]; testRun?: boolean } = {}) {
  return mount(PartyBar, {
    props: { selectedIds: options.selectedIds },
    global: {
      stubs: { RestDialog: RestDialogStub, RestSaveDialog: true, PartyXpAward: true, PartyRestDialog: true },
      provide: options.testRun ? { [TEST_RUN as symbol]: { active: () => true, sheets: (m: PartyMember[]) => m } } : {},
    },
  });
}
const button = (w: ReturnType<typeof mountBar>, label: string) => w.findAll("button").find((b) => b.text() === label);

beforeEach(() => {
  setActivePinia(createPinia());
  mocks.takeRest.mockReset().mockResolvedValue({ status: "rested", recharged: [] });
  mocks.update.mockReset();
  mocks.rules = {};
  mocks.party = [hero("Ash"), hero("Bo", { rest_called: "short" })];
});

describe("PartyBar waiting line", () => {
  // Bug caught: a hero nobody can answer for waiting forever, or the DM's take resting the wrong hero or resting twice.
  it("takes the called rest for that hero, once, with the dice the dialog rolled", async () => {
    const w = mountBar();
    expect(w.findAll("[data-waiting]")).toHaveLength(1);
    await button(w, "Take it for them")?.trigger("click");
    expect(w.find(".confirm").text()).toBe("Bo short");
    await w.find(".confirm").trigger("click");
    await flushPromises();
    expect(mocks.takeRest).toHaveBeenCalledTimes(1);
    expect(mocks.takeRest.mock.calls[0]).toMatchObject([{ id: "Bo" }, "short", { hitDice: { c1: 1 }, healing: 5 }]);
    expect(w.find(".confirm").exists()).toBe(false);
  });

  // Bug caught: Cancel closing nothing on the row, so the hero's sheet keeps asking.
  it("cancels the call on the hero's row", async () => {
    const w = mountBar();
    await button(w, "Cancel")?.trigger("click");
    await flushPromises();
    expect(mocks.update).toHaveBeenCalledWith({ id: "Bo", update: { rest_called: null } });
    expect(mocks.takeRest).not.toHaveBeenCalled();
  });
});

describe("PartyBar", () => {
  // Bug caught: XP handed out at a table that levels by milestone.
  it("offers Award XP only under XP levelling", () => {
    expect(button(mountBar(), "Award XP")).toBeUndefined();
    mocks.rules = { xp_levelling: true };
    expect(button(mountBar(), "Award XP")).toBeDefined();
  });

  // Bug caught: the roster's picked heroes ignored, so the rest is set up for everyone.
  it("presets the dialogs from the picked heroes, else everyone", () => {
    const preset = (w: ReturnType<typeof mountBar>) => w.findComponent({ name: "PartyRestDialog" }).props("preset");
    expect(preset(mountBar({ selectedIds: ["Bo"] }))).toEqual(["Bo"]);
    expect(preset(mountBar())).toEqual(["Ash", "Bo"]);
  });

  // Bug caught: a rehearsal's bar resting the real party, or looking as if it had.
  it("is disabled, with the reason, during a test run", () => {
    mocks.rules = { xp_levelling: true };
    const w = mountBar({ testRun: true });
    for (const label of ["Long rest", "Short rest", "Award XP", "Take it for them", "Cancel"]) {
      expect(button(w, label)?.attributes("disabled"), label).toBeDefined();
    }
    expect(w.text()).toContain("A test run is on. Nothing is written to sheets.");
  });
});
