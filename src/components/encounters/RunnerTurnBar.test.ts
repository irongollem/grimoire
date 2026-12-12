// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { mount } from "@vue/test-utils";
import type { RunCombatant } from "@/types/encounter.types";
import RunnerTurnBar from "./RunnerTurnBar.vue";
import { useEncounterRunStore } from "@/stores/encounterRun";

const beastArt = vi.hoisted(() => ({ byId: new Map<string, { image_url: string | null }>() }));
vi.mock("@/composables/monsters/useMonstersByIds", () => ({
  useMonstersByIds: () => ({ data: { value: beastArt.byId } }),
}));

vi.mock("@/composables/campaign/useCampaignSession", () => ({ useCampaignSession: () => ({ session: { value: null } }) }));
vi.mock("vue-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vue-router")>()),
  useRouter: () => ({ push: vi.fn() }),
}));

function combatant(id: string, initiative: number | null): RunCombatant {
  return {
    instance_id: id, type: "monster", name: `Name ${id}`, faction_id: "f", initiative, hp: 10, max_hp: 10, ac: "12",
    conditions: [], curses: [], death_saves: { successes: 0, failures: 0 }, dex_mod: 0,
  };
}

const stubs = { FocalImage: true };
const mountBar = () => mount(RunnerTurnBar, { props: { encounterId: "enc1", isLive: false }, global: { stubs } });
const button = (w: ReturnType<typeof mount>, text: string) =>
  w.findAll("button").find((b) => b.text().includes(text));

describe("RunnerTurnBar", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    // The lobby: a fresh store starts at round 1, the runner opens at 0.
    useEncounterRunStore().round = 0;
  });

  // Bug caught: the phone's Start fight never reaching the runner, or the old Roll initiative left beside it.
  it("offers only Start fight before round 1, and passes its plan up", async () => {
    useEncounterRunStore().combatants = [combatant("a", null)];
    const w = mountBar();
    expect(w.findAll("button").map((b) => b.text())).toEqual(["Start fight"]);
    await button(w, "Start fight")!.trigger("click", { shiftKey: true });
    expect(w.emitted("start")).toEqual([[{ heroes: "dm", share: false }]]);
  });

  it("in combat the centre opens the active combatant and shows where the round stands", async () => {
    const store = useEncounterRunStore();
    store.combatants = [combatant("a", 18), combatant("b", 12)];
    store.round = 2;
    store.activeIndex = 1;
    const w = mountBar();
    const centre = w.find("[aria-label='Open the active combatant']");
    expect(centre.text()).toContain("Name b");
    expect(centre.text()).toContain("Round 2 · 2 of 2");
    await centre.trigger("click");
    expect(w.emitted("open-active")).toHaveLength(1);
    expect(button(w, "Start fight")).toBeUndefined();
  });

  it("Next and Previous emit their own events, not each other's", async () => {
    const store = useEncounterRunStore();
    store.combatants = [combatant("a", 18)];
    store.round = 1;
    const w = mountBar();
    await button(w, "Next")!.trigger("click");
    await w.find("[aria-label='Previous turn']").trigger("click");
    expect(w.emitted("next")).toHaveLength(1);
    expect(w.emitted("prev")).toHaveLength(1);
  });
});
