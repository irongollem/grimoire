// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import type { RunCombatant } from "@/types/encounter.types";

// The runner wires a dozen data composables; none of them is under test here.
const isMobile = ref(false);
const canOpenBattleMap = ref(false);
const h = await vi.hoisted(async () => {
  const { ref: vueRef } = await import("vue");
  return {
    query: { value: {} as Record<string, string> },
    replace: vi.fn(),
    push: vi.fn(),
    confirm: vi.fn(),
    lifecycle: vi.fn(),
    releaseFight: vi.fn(),
    ensureSession: vi.fn(),
    isLive: vueRef(false),
    loaded: vueRef(true),
    site: vueRef<{ id: string; name: string } | null>(null),
    promptRoll: vi.fn(),
    extras: { value: {} as Record<string, unknown> },
  };
});
vi.mock("@/composables/party/useCarryBurden", async () => (await import("@/test/optionalRulesFake")).carryBurdenFake());
vi.mock("@/composables/encounters/useFlanking", async () => (await import("@/test/optionalRulesFake")).flankingFake());
vi.mock("@/composables/useBreakpoint", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/composables/useBreakpoint")>()),
  useIsMobile: () => isMobile,
}));
vi.mock("vue-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vue-router")>()),
  useRouter: () => ({ push: h.push, replace: h.replace }),
  useRoute: () => ({ params: { id: "enc1" }, get query() { return h.query.value; } }),
}));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: h.confirm }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ info: vi.fn(), error: vi.fn(), fromError: vi.fn() }) }));
vi.mock("@/composables/encounters/useEncounters", () => ({ useEncounter: () => ({ data: ref(null) }) }));
// The Play bar names the site a fight is in (its back link); no site here, so no location reads.
vi.mock("@/composables/locations/useEncounterSite", () => ({ useEncounterSite: () => h.site }));
vi.mock("@/composables/encounters/useCombatExploration", () => ({
  useCombatExploration: () => ({
    canOpenBattleMap,
    battleMapDisabledReason: ref(""),
    mapPlaceId: ref("map-place"),
  }),
}));
vi.mock("@/composables/campaign/useCampaignSession", () => ({ ensureCampaignSession: h.ensureSession }));
vi.mock("@/composables/party/useActiveParty", () => ({ useActiveParty: () => ({ data: ref([]) }) }));
// The Play screen's turn card reads the turn's saves; this file is about the runner around it.
vi.mock("@/composables/encounters/useActionResolution", () => ({ useActionResolution: () => ({ creatureFor: () => ({}), rollConditionSave: vi.fn() }) }));
vi.mock("@/composables/encounters/useEventSaves", () => ({
  useTurnPrompts: () => ({ prompts: ref({ start: [], end: [] }), results: ref({}), rolling: ref(false), roll: vi.fn() }),
  useOwnSaveRoll: () => vi.fn(),
}));
vi.mock("@/composables/encounters/useCompanions", () => ({ useCompanions: () => ({ data: ref([]) }) }));
vi.mock("@/composables/npcs/useNpcs", () => ({ useUpdateNpc: () => ({ mutateAsync: vi.fn() }) }));
// The point of the test: not live, and not able to go live.
vi.mock("@/composables/encounters/useEncounterLive", () => ({
  useEncounterLive: () => ({ isLive: h.isLive, liveStateLoaded: h.loaded }),
}));
// The transport is tested on its own (useFightCommands.test.ts); here only what the runner sends through it.
vi.mock("@/composables/encounters/useFightCommands", () => ({
  useFightCommands: () => ({ lifecycle: h.lifecycle, takeTurn: vi.fn(), requestPartySync: vi.fn(), releaseFight: h.releaseFight }),
}));
vi.mock("@/composables/encounters/useDiscoveredMonsters", () => ({ useAutoDiscoverMonsters: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll: h.promptRoll }) }));
// The campaign's grants are queries; the runner asks them through this, and a test says what a character brings.
vi.mock("@/composables/encounters/useCombatantExtras", () => ({ useCombatantExtras: () => ({ extrasFor: async () => h.extras.value }) }));
vi.mock("@/composables/rules/useOptionalRules", () => ({
  useOptionalRules: () => ({ data: ref(undefined) }),
  isRuleEffectivelyEnabled: () => false,
}));
vi.mock("@/composables/encounters/useTurnTimerConfig", () => ({
  useTurnTimerConfig: () => ({ turnTimerSeconds: ref(null), turnResetKey: ref("k") }),
}));
vi.mock("@/lib/audio/audioTriggers", () => ({ requestAudioTheme: vi.fn(), releaseAudioTheme: vi.fn() }));
vi.mock("@/composables/encounters/useEvergreenWildShape", () => ({ useEvergreenWildShape: vi.fn() }));

import EncounterRunner from "./EncounterRunner.vue";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { useCampaignStore } from "@/stores/campaign";
import { useAskPrefillStore } from "@/stores/ui/askPrefill";

const beastArt = vi.hoisted(() => ({ byId: new Map<string, { image_url: string | null }>() }));
// The Play screen's turn card reads class rows for a character; there are none to read here.
vi.mock("@/composables/features/useGrantedClassFeatures", async (orig) => {
  const { ref: r } = await import("vue");
  return { ...(await orig<object>()), useCampaignGrants: () => ({ ready: r(true), grantedFor: () => [], settled: () => Promise.resolve() }) };
});
vi.mock("@/composables/party/useWornGear", async () => {
  const { ref: r } = await import("vue");
  return { useWornGear: () => ({ wornGearFor: () => [], isReady: r(true) }) };
});
vi.mock("@/composables/useRowsByIds", async (orig) => ({
  ...(await orig<typeof import("@/composables/useRowsByIds")>()),
  useRowsByIds: (await import("@/test/classRowsByIds")).classRowsByIds(() => []),
}));
vi.mock("@/composables/party/useCharacterClasses", async (orig) => ({
  ...(await orig<object>()),
  useAllCampaignCharacterClasses: (await import("@/test/classRowsByIds")).campaignClassRows(() => []),
}));
vi.mock("@/composables/monsters/useMonstersByIds", () => ({
  useMonstersByIds: () => ({ data: { value: beastArt.byId } }),
}));

function combatant(id: string): RunCombatant {
  return {
    instance_id: id, type: "monster", name: `Name ${id}`, faction_id: "f", initiative: 10, hp: 10, max_hp: 10, ac: "12",
    conditions: [], curses: [], death_saves: { successes: 0, failures: 0 }, dex_mod: 0,
  };
}

const stubs = {
  RouterLink: { template: "<a><slot /></a>" },
  ManualHelpLink: true, TurnTimer: true, FocalImage: true,
  RunnerDueConditions: true, RunnerPendingEvents: true, RunnerBossMechanics: true, RunnerSurprisePanel: true,
  RunnerCombatantList: true, RunnerSpawnPanel: true, RunnerDmTools: true,
  RunnerToolsSheet: true, DmNoteBox: true, PlayMap: true, PlayPhoneMap: true,
  RunnerEntityDetail: { template: "<div data-testid='detail' />" },
  ComplicationGeneratorDialog: { name: "ComplicationGeneratorDialog", props: ["modelValue", "mode", "steerSeed"], template: "<div data-testid='complication' :data-open='modelValue' :data-mode='mode'>{{ steerSeed?.text }}</div>" },
};

function mountRunner() {
  return mount(EncounterRunner, { global: { stubs }, attachTo: document.body });
}

describe("EncounterRunner", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    document.body.innerHTML = "";
    const store = useEncounterRunStore();
    store.combatants = [combatant("a"), combatant("b")];
    store.round = 0;
    canOpenBattleMap.value = false;
    h.query.value = {};
    h.site.value = null;
    h.isLive.value = false;
    h.loaded.value = true;
    for (const fn of [h.replace, h.push, h.confirm, h.lifecycle, h.ensureSession]) fn.mockReset();
    h.confirm.mockResolvedValue(true);
    h.lifecycle.mockResolvedValue({ effectFailures: [] });
    // The real one lets go of the runner's own fight in the store, which is what these tests look for.
    h.releaseFight.mockImplementation(() => useEncounterRunStore().reset());
    h.ensureSession.mockResolvedValue({ id: "session-1", started: false });
    useCampaignStore().activeCampaignId = "camp-1";
  });

  // Bug caught: Ask Grimoire's complication opened the fight with the dialog shut and the DM's wording lost.
  it("opens the complication dialog with the steer Ask Grimoire left, and not otherwise", () => {
    isMobile.value = false;
    const campaign = useCampaignStore();
    campaign.activeCampaign = { id: "camp-1", ai_enabled: true } as typeof campaign.activeCampaign;
    useAskPrefillStore().offer("complication", "a rope bridge starts to fray");
    const w = mountRunner();
    const dialog = w.get("[data-testid=complication]");
    expect(dialog.attributes("data-open")).toBe("true");
    expect(dialog.attributes("data-mode")).toBe("complication");
    expect(dialog.text()).toBe("a rope bridge starts to fray");
    w.unmount();
    expect(mountRunner().get("[data-testid=complication]").attributes("data-open")).toBe("false");
  });

  // Bug caught: Ask could only ever open the Complication mode, so "bring reinforcements" opened the wrong dialog.
  it("opens the dialog in Reinforcements when the request named that mode", () => {
    isMobile.value = false;
    const campaign = useCampaignStore();
    campaign.activeCampaign = { id: "camp-1", ai_enabled: true } as typeof campaign.activeCampaign;
    useAskPrefillStore().offer("complication", "wolves from the north", { mode: "reinforcements" });
    const dialog = mountRunner().get("[data-testid=complication]");
    expect(dialog.attributes("data-mode")).toBe("reinforcements");
    expect(dialog.text()).toBe("wolves from the north");
  });

  // A DM who is not live (or has no campaign, so no Go Live) could never begin combat.
  it("desktop: Start combat is offered in the lobby when the DM is not live", () => {
    isMobile.value = false;
    const w = mountRunner();
    expect(w.findAll("button").some((b) => b.text().includes("Start Combat"))).toBe(true);
  });

  // Bug caught: the "not everyone has rolled" question answered after the fight was ended or another one opened
  // started combat in whatever fight the store held by then.
  it("starts only the fight the question was asked about", async () => {
    isMobile.value = false;
    const store = useEncounterRunStore();
    store.encounterId = "enc1";
    store.combatants = [{ ...combatant("p"), type: "player", party_member_id: "pm-1", initiative: null }, combatant("b")];
    const start = vi.spyOn(store, "startCombat");
    let answer: (go: boolean) => void = () => {};
    h.confirm.mockReturnValue(new Promise<boolean>((resolve) => { answer = resolve; }));
    const press = async () => {
      const w = mountRunner();
      await w.findAll("button").find((b) => b.text().includes("Start Combat"))?.trigger("click");
      return w;
    };

    await press();
    store.encounterId = "another-fight";
    answer(true);
    await flushPromises();
    expect(start).not.toHaveBeenCalled();

    // positive control: with the same fight still there, the answer starts it
    store.encounterId = "enc1";
    h.confirm.mockResolvedValue(true);
    await press();
    await flushPromises();
    expect(start).toHaveBeenCalled();
  });

  it("fails if the notice about unsaved changes is missing on the desktop or the phone runner, or shows with no failed send", () => {
    const store = useEncounterRunStore();
    for (const mobile of [false, true]) {
      isMobile.value = mobile;
      store.unsentBatches = 2;
      store.sendFailures = 0;
      expect(mountRunner().find("[data-testid=runner-unsaved]").exists()).toBe(false);
      store.sendFailures = 1;
      expect(mountRunner().find("[data-testid=runner-unsaved]").text()).toContain("2 changes are not saved yet");
    }
  });

  it("desktop: Start combat is gone once combat has begun", () => {
    isMobile.value = false;
    useEncounterRunStore().round = 1;
    const w = mountRunner();
    expect(w.findAll("button").some((b) => b.text().includes("Start Combat"))).toBe(false);
  });

  it("phone: Start combat is in the turn bar when not live, and the desktop top bar is not drawn", () => {
    isMobile.value = true;
    const w = mountRunner();
    expect(w.find("[data-testid=turn-bar]").text()).toContain("Start combat");
    expect(w.find(".runner-topbar").exists()).toBe(false);
  });

  it("phone: the turn bar's centre opens the active combatant's stat block full-screen", async () => {
    isMobile.value = true;
    const store = useEncounterRunStore();
    store.round = 1;
    const w = mountRunner();
    expect(document.body.querySelector("[data-testid=detail]")).toBeNull();
    await w.find("[aria-label='Open the active combatant']").trigger("click");
    expect(document.body.querySelector("[data-testid=detail]")).not.toBeNull();
    expect(document.body.querySelector(".fixed.inset-0")).not.toBeNull();
  });

  describe("with a battle map (the Play screen)", () => {
    beforeEach(() => {
      isMobile.value = false;
      canOpenBattleMap.value = true;
    });

    // #1125 decision 9: one screen from tablet up, so the old top bar and list body are gone.
    it("draws the Play screen instead of the classic top bar and list", () => {
      const w = mountRunner();
      expect(w.find("[data-testid=play-layout]").exists()).toBe(true);
      expect(w.find(".runner-topbar").exists()).toBe(false);
      expect(w.find(".runner-body-wrap").exists()).toBe(false);
    });

    it("names the round once combat runs, and offers Roll and Start only before it", () => {
      const pre = mountRunner();
      expect(pre.find("[data-testid=play-round-chip]").exists()).toBe(false);
      expect(pre.findAll("button").some((b) => b.text().includes("Start Combat"))).toBe(true);
      pre.unmount();

      const store = useEncounterRunStore();
      store.started = true;
      store.round = 3;
      const running = mountRunner();
      expect(running.find("[data-testid=play-round-chip]").text()).toBe("Fighting · Round 3");
      expect(running.findAll("button").some((b) => b.text().includes("Start Combat"))).toBe(false);
    });

    it("Next turn passes the turn to the next combatant in initiative order", async () => {
      const store = useEncounterRunStore();
      store.combatants = [{ ...combatant("a"), initiative: 15 }, { ...combatant("b"), initiative: 5 }];
      store.started = true;
      store.round = 1;
      store.activeIndex = 0;
      const w = mountRunner();
      await w.findAll("button").find((b) => b.text().includes("Next turn"))!.trigger("click");
      expect(store.activeCombatant?.instance_id).toBe("b");
    });

    it("Next turn is not offered as a live control before combat starts", () => {
      const w = mountRunner();
      const next = w.findAll("button").find((b) => b.text().includes("Next turn"))!;
      expect(next.attributes("disabled")).toBeDefined();
    });

    it("the initiative column lists everyone, sorted, and the one whose turn it is wears the bookmark edge", () => {
      const store = useEncounterRunStore();
      store.combatants = [{ ...combatant("a"), initiative: 5 }, { ...combatant("b"), initiative: 15 }];
      store.started = true;
      store.round = 1;
      store.activeIndex = 0;
      const w = mountRunner();
      const rows = w.findAll("[aria-label='Initiative order'] li");
      expect(rows.map((r) => r.text())).toEqual([expect.stringContaining("Name b"), expect.stringContaining("Name a")]);
      expect(rows[0].find("[data-turn=true]").exists()).toBe(true);
      expect(rows[1].find("[data-turn=true]").exists()).toBe(false);
    });
  });

  // In the lobby activeIndex still points at the first row, but nobody's turn has begun.
  it("marks nobody's turn before combat has started", () => {
    const store = useEncounterRunStore();
    store.combatants = [{ ...combatant("a"), initiative: 5 }];
    canOpenBattleMap.value = true;
    isMobile.value = false;
    const w = mountRunner();
    expect(w.find("[data-turn=true]").exists()).toBe(false);
  });

  it("phone with a battle map: a List | Map switch sits under the header and Map swaps the list for the map", async () => {
    isMobile.value = true;
    canOpenBattleMap.value = true;
    const w = mountRunner();
    expect(w.findComponent({ name: "PlayPhoneMap" }).exists()).toBe(false);
    await w.findAll("button").find((b) => b.text() === "Map")!.trigger("click");
    expect(w.findComponent({ name: "PlayPhoneMap" }).exists()).toBe(true);
  });

  it("phone without a battle map has no switch", () => {
    isMobile.value = true;
    const w = mountRunner();
    expect(w.findAll("button").some((b) => b.text() === "Map")).toBe(false);
  });

  // #1133 decision 7: the Explore screen's "Start it" lands here with ?live=1.
  describe("arriving with ?live=1", () => {
    it("goes live once, in the session it ensured, and drops the query", async () => {
      h.query.value = { live: "1", keep: "x" };
      mountRunner();
      await flushPromises();
      expect(h.lifecycle).toHaveBeenCalledTimes(1);
      expect(h.lifecycle).toHaveBeenCalledWith({ type: "go_live", sessionId: "session-1" });
      expect(h.replace).toHaveBeenCalledWith({ query: { keep: "x" } });
    });

    it("does not go live again when the fight already is, but still drops the query", async () => {
      h.query.value = { live: "1" };
      h.isLive.value = true;
      mountRunner();
      await flushPromises();
      expect(h.lifecycle).not.toHaveBeenCalled();
      expect(h.replace).toHaveBeenCalledWith({ query: {} });
    });

    it("waits for the live row to be read before deciding", async () => {
      h.query.value = { live: "1" };
      h.loaded.value = false;
      mountRunner();
      await flushPromises();
      expect(h.lifecycle).not.toHaveBeenCalled();
    });

    it("does nothing without the query", async () => {
      mountRunner();
      await flushPromises();
      expect(h.lifecycle).not.toHaveBeenCalled();
      expect(h.replace).not.toHaveBeenCalled();
    });
  });

  const handlers = (w: ReturnType<typeof mountRunner>) =>
    (w.vm as unknown as { $: { setupState: { handleEndCombat: () => Promise<void>; handleAbandon: () => Promise<void>; handleGoLive: () => Promise<void> } } }).$.setupState;

  describe("Go Live, End combat and Abandon are commands the server carries out", () => {
    it("fails if turning Go Live off ends the fight instead of only stopping the show to the players", async () => {
      h.isLive.value = true;
      await handlers(mountRunner()).handleGoLive();
      expect(h.lifecycle).toHaveBeenCalledTimes(1);
      expect(h.lifecycle).toHaveBeenCalledWith({ type: "go_private" });
      expect(h.push).not.toHaveBeenCalled();
    });

    it("fails if End combat names no site, or still writes the characters and the party's standing itself", async () => {
      h.site.value = { id: "site-1", name: "The Barrow" };
      const store = useEncounterRunStore();
      const w = mountRunner();
      await handlers(w).handleEndCombat();
      expect(h.lifecycle).toHaveBeenCalledWith({ type: "end_combat", siteId: "site-1" });
      expect(store.encounterId).toBeNull(); // the run is let go of
      expect(h.push).toHaveBeenCalledWith("/locations/site-1/explore");
    });

    it("fails if End combat on a fight outside any site names one", async () => {
      await handlers(mountRunner()).handleEndCombat();
      expect(h.lifecycle).toHaveBeenCalledWith({ type: "end_combat", siteId: null });
    });

    it("fails if a refused End combat clears the run and leaves, losing the fight the server still holds", async () => {
      h.lifecycle.mockRejectedValue(new Error("down"));
      const store = useEncounterRunStore();
      store.encounterId = "enc1";
      await handlers(mountRunner()).handleEndCombat();
      expect(store.encounterId).toBe("enc1");
      expect(h.push).not.toHaveBeenCalled();
    });

    it("fails if Abandon is not sent as the abandon command, or does not go back to the encounter", async () => {
      await handlers(mountRunner()).handleAbandon();
      expect(h.lifecycle).toHaveBeenCalledWith({ type: "abandon" });
      expect(h.push).toHaveBeenCalledWith("/encounters/enc1");
    });

    it("fails if cancelling the confirm still sends the command", async () => {
      h.confirm.mockResolvedValue(false);
      const w = mountRunner();
      await handlers(w).handleEndCombat();
      await handlers(w).handleAbandon();
      expect(h.lifecycle).not.toHaveBeenCalled();
    });
  });

  describe("while a command waits for the server", () => {
    it("fails if the turn can still be passed while the fight is busy", () => {
      canOpenBattleMap.value = true;
      isMobile.value = false;
      const store = useEncounterRunStore();
      store.started = true;
      store.round = 1;
      store.busy = true;
      const w = mountRunner();
      const next = w.findAll("button").find((b) => b.text().includes("Next turn"))!;
      expect(next.attributes("disabled")).toBeDefined();
    });
  });

  // Bug caught: the runner's initiative roll judging a character by its conditions alone, so a feature's advantage never reached it.
  it("rolls a character's initiative with the features it brings", async () => {
    const store = useEncounterRunStore();
    store.combatants = [{ ...combatant("p"), type: "player", party_member_id: "pm-1", initiative: null }];
    h.promptRoll.mockResolvedValue({ total: 14 });
    h.extras.value = { features: [{ feature: { id: "fi", name: "Feral Instinct" }, classLevel: 7, mechanics: { passive: [{ kind: "d20_mode", test: { roll: "initiative" }, mode: "advantage" }] } }] };
    mountRunner();
    await store.rollInitiative("p");
    expect(h.promptRoll).toHaveBeenCalledWith(expect.objectContaining({ modes: ["advantage"], silent: true }));
    expect(store.combatants[0].initiative).toBe(14);
  });
});
