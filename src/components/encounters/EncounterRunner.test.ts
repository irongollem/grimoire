// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import { DEFAULT_FACTIONS, type RunCombatant } from "@/types/encounter.types";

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
    liveState: vueRef<{ encounter_id: string; is_running: boolean } | null>(null),
    toastError: vi.fn(),
        site: vueRef<{ id: string; name: string } | null>(null),
    promptRoll: vi.fn(),
    extras: { value: {} as Record<string, unknown> },
    members: vueRef<{ user_id: string; role: string; party_member_id: string | null }[] | undefined>([]),
    online: vueRef<string[]>([]),
    ruleset: vueRef("2014"),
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
vi.mock("@/composables/rules/useRuleset", async (orig) => ({ ...(await orig<object>()), useTableRuleset: () => ({ ruleset: h.ruleset }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ info: vi.fn(), error: h.toastError }) }));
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
vi.mock("@/composables/campaign/useCampaignSession", () => ({
  ensureCampaignSession: h.ensureSession,
  useCampaignSession: () => ({ session: ref(null) }),
}));
vi.mock("@/composables/party/useActiveParty", () => ({ useActiveParty: () => ({ data: ref([]) }) }));
vi.mock("@/composables/campaign/useCampaignMembers", () => ({ useCampaignMembers: () => ({ data: h.members }) }));
vi.mock("@/composables/campaign/useCampaignPresence", () => ({
  useCampaignPresence: () => ({ isOnline: (id: string) => h.online.value.includes(id) }),
}));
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
  useEncounterLive: () => ({ isLive: h.isLive, liveState: h.liveState, liveStateLoaded: h.loaded }),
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
import { FightRequestError } from "@/lib/encounters/fightWire";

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
  RunnerEntityDetail: {
    name: "RunnerEntityDetail",
    props: ["selectedId", "selectedTrapId", "status", "returnTo", "closable"],
    emits: ["close", "toggle-pin", "back-to-turn"],
    template: "<div data-testid='detail' />",
  },
  ComplicationGeneratorDialog: { name: "ComplicationGeneratorDialog", props: ["modelValue", "mode", "steerSeed"], template: "<div data-testid='complication' :data-open='modelValue' :data-mode='mode'>{{ steerSeed?.text }}</div>" },
};

function mountRunner() {
  return mount(EncounterRunner, { global: { stubs }, attachTo: document.body });
}

// A runner left mounted keeps watching the shared refs, and an action it calls on its old store makes that test's pinia
// the active one again, so the next test would read the last one's fight.
enableAutoUnmount(afterEach);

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
    h.members.value = [{ user_id: "u1", role: "player", party_member_id: "pm-1" }];
    h.ruleset.value = "2014";
    h.online.value = ["u1"];
    h.loaded.value = true;
    h.liveState.value = null;
    for (const fn of [h.replace, h.push, h.confirm, h.lifecycle, h.ensureSession, h.promptRoll, h.toastError]) fn.mockReset();
    canOpenBattleMap.value = false;
    isMobile.value = false;
    h.promptRoll.mockResolvedValue({ total: 14 });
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

  const buttonTexts = (w: ReturnType<typeof mountRunner>) => w.findAll("button").map((b) => b.text());
  const hero = (over: Partial<RunCombatant> = {}): RunCombatant => ({ ...combatant("p"), type: "player", party_member_id: "pm-1", initiative: null, ...over });
  const shiftClickStart = async (w: ReturnType<typeof mountRunner>) => {
    await w.findAll("button").find((b) => b.text() === "Start fight")!.trigger("click", { shiftKey: true });
    await flushPromises();
  };
  const SURFACES = [
    ["the classic bar", false, false],
    ["the Play bar", false, true],
    ["the phone turn bar", true, false],
  ] as const;

  // Bug caught: a lobby still offering the three old buttons beside Start fight, or a DM who is not live getting none.
  it.each(SURFACES)("%s offers one Start fight in the lobby, and none of the old start buttons", (_name, mobile, map) => {
    isMobile.value = mobile;
    canOpenBattleMap.value = map;
    const texts = buttonTexts(mountRunner());
    expect(texts.filter((t) => t === "Start fight")).toHaveLength(1);
    expect(texts.some((t) => /roll initiative|start combat/i.test(t))).toBe(false);
  });

  // Bug caught: a surface whose button never reaches the runner, or one not told the fight is live (so it has the DM
  // roll for players who were asked to roll).
  it.each(SURFACES)("%s starts a live lobby without going live again, leaving the hero to their player", async (_name, mobile, map) => {
    isMobile.value = mobile;
    canOpenBattleMap.value = map;
    h.isLive.value = true;
    const store = useEncounterRunStore();
    store.encounterId = "enc1";
    store.combatants = [hero(), { ...combatant("m"), initiative: null }];
    await shiftClickStart(mountRunner());
    expect(store.started).toBe(true);
    expect(store.combatants.find((c) => c.instance_id === "p")!.initiative).toBeNull();
    expect(store.combatants.find((c) => c.instance_id === "m")!.initiative).toBe(14);
    expect(h.lifecycle).not.toHaveBeenCalled();
  });

  // Bug caught: pressed before the members are read, "Players roll" rolled for every hero without saying so.
  it("asks to try again rather than roll for the heroes before it knows who is at the table", async () => {
    isMobile.value = false;
    h.isLive.value = true;
    h.members.value = undefined;
    const store = useEncounterRunStore();
    store.encounterId = "enc1";
    store.combatants = [hero()];
    await shiftClickStart(mountRunner());
    expect(store.started).toBe(false);
    expect(h.promptRoll).not.toHaveBeenCalled();
    expect(h.toastError).toHaveBeenCalled();
  });

  it("offers no Start fight once combat has begun", () => {
    isMobile.value = false;
    useEncounterRunStore().round = 1;
    expect(buttonTexts(mountRunner())).not.toContain("Start fight");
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
      expect(w.findComponent({ name: "RunnerTopBar" }).exists()).toBe(false);
      expect(w.find(".runner-body-wrap").exists()).toBe(false);
    });

    it("names the round once combat runs", () => {
      const pre = mountRunner();
      expect(pre.find("[data-testid=play-round-chip]").exists()).toBe(false);
      pre.unmount();

      const store = useEncounterRunStore();
      store.started = true;
      store.round = 3;
      expect(mountRunner().find("[data-testid=play-round-chip]").text()).toBe("Fighting · Round 3");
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

    it("Next turn is not offered before combat starts", () => {
      expect(mountRunner().findAll("button").some((b) => b.text().includes("Next turn"))).toBe(false);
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

  // #1437: Start fight pressed elsewhere lands here with ?start=.
  describe("arriving with ?start=", () => {
    const store = () => useEncounterRunStore();
    const initiativeOf = (id: string) => store().combatants.find((c) => c.instance_id === id)!.initiative;

    beforeEach(() => {
      store().encounterId = "enc1";
      store().combatants = [hero(), { ...combatant("m"), initiative: null }];
    });

    async function arrive(query: Record<string, string>) {
      h.query.value = query;
      mountRunner();
      await flushPromises();
    }

    it("goes live once and starts, leaving a hero to their player, and drops only its own query", async () => {
      await arrive({ start: "players", share: "1", keep: "x" });
      expect(h.lifecycle).toHaveBeenCalledTimes(1);
      expect(h.lifecycle).toHaveBeenCalledWith({ type: "go_live", sessionId: "session-1" });
      expect(store().started).toBe(true);
      expect(initiativeOf("p")).toBeNull();
      expect(initiativeOf("m")).toBe(14);
      expect(h.replace).toHaveBeenCalledWith({ query: { keep: "x" } });
    });

    // Bug caught: "Players roll" leaving a hero blank that nobody can roll for, or rolling over one who can.
    it.each([
      ["their player is offline", () => (h.online.value = [])],
      ["no player is seated on them", () => (h.members.value = [])],
      ["only the DM is seated on them", () => (h.members.value = [{ user_id: "u1", role: "dm", party_member_id: "pm-1" }])],
    ])("rolls for a hero when players roll but %s", async (_name, arrange) => {
      arrange();
      await arrive({ start: "players", share: "1" });
      expect(initiativeOf("p")).toBe(14);
      expect(store().started).toBe(true);
    });

    it("waits until it knows who is at the table", async () => {
      h.members.value = undefined;
      await arrive({ start: "players", share: "1" });
      expect(store().started).toBe(false);
      h.members.value = [{ user_id: "u1", role: "player", party_member_id: "pm-1" }];
      await flushPromises();
      expect(store().started).toBe(true);
      expect(initiativeOf("p")).toBeNull();
    });

    describe("with a surprised side", () => {
      const side = (id: string, faction_id: string, over: Partial<RunCombatant> = {}): RunCombatant => ({ ...combatant(id), faction_id, initiative: null, ...over });
      const surprisedIds = () => store().combatants.filter((c) => c.surprised).map((c) => c.instance_id);
      const rolledWithDisadvantage = () =>
        h.promptRoll.mock.calls.filter(([args]) => args.modes.includes("disadvantage")).map(([args]) => args.label);

      beforeEach(() => {
        h.ruleset.value = "2024";
        store().factions = DEFAULT_FACTIONS;
        store().combatants = [hero({ faction_id: "players" }), side("friend", "ally"), side("foe", "enemy"), side("bystander", "neutral")];
      });

      // SRD 5.2 "Surprise": "Disadvantage on the Initiative roll". Bug caught: the mark set after the rolls, or lost on the way.
      it.each([
        ["enemies", ["foe"], ["Initiative · Name foe"]],
        ["party", ["p", "friend"], ["Initiative · Name p", "Initiative · Name friend"]],
      ])("marks the %s and nobody else before anyone rolls", async (surprised, marked, disadvantaged) => {
        await arrive({ start: "dm", surprised });
        expect(surprisedIds()).toEqual(marked);
        expect(rolledWithDisadvantage()).toEqual(disadvantaged);
        expect(h.replace).toHaveBeenCalledWith({ query: {} });
      });

      // Bug caught: the players saw the fight, and could roll, before their hero was marked.
      it("has the marks on the fight before it goes live, and keeps one the DM made in the lobby", async () => {
        store().toggleSurprised("foe");
        let atGoLive: string[] = [];
        h.lifecycle.mockImplementation(async () => {
          atGoLive = surprisedIds();
          return { effectFailures: [] };
        });
        await arrive({ start: "players", share: "1", surprised: "party,enemies" });
        expect(atGoLive).toEqual(["p", "friend", "foe"]);
        expect(surprisedIds()).toEqual(["p", "friend", "foe"]);
      });

      it("surprises nobody in a fight already under way", async () => {
        store().started = true;
        store().round = 2;
        await arrive({ start: "dm", share: "1", surprised: "enemies" });
        expect(surprisedIds()).toEqual([]);
      });
    });

    it("starts an unshared fight without going live, with nobody left blank", async () => {
      await arrive({ start: "dm" });
      expect(h.lifecycle).not.toHaveBeenCalled();
      expect(initiativeOf("p")).toBe(14);
      expect(store().started).toBe(true);
    });

    it("keeps what players rolled in a lobby that is already live", async () => {
      h.isLive.value = true;
      store().combatants = [hero({ initiative: 19 })];
      await arrive({ start: "players", share: "1" });
      expect(h.lifecycle).not.toHaveBeenCalled();
      expect(initiativeOf("p")).toBe(19);
      expect(store().started).toBe(true);
    });

    // Bug caught: asking to share a fight under way silently did nothing (#1437).
    it("shares a running unshared fight without rolling or restarting it", async () => {
      store().started = true;
      store().round = 2;
      await arrive({ start: "dm", share: "1" });
      expect(h.lifecycle).toHaveBeenCalledExactlyOnceWith({ type: "go_live", sessionId: "session-1" });
      expect(h.promptRoll).not.toHaveBeenCalled();
      expect(store().round).toBe(2);
      expect(initiativeOf("p")).toBeNull();
    });

    // Bug caught: a reload re-rolling, or restarting, a fight under way.
    it("leaves a running fight alone when nothing is to be shared, and still drops the query", async () => {
      store().started = true;
      store().round = 2;
      await arrive({ start: "dm" });
      expect(h.lifecycle).not.toHaveBeenCalled();
      expect(h.promptRoll).not.toHaveBeenCalled();
      expect(store().round).toBe(2);
      expect(h.replace).toHaveBeenCalledWith({ query: {} });
    });

    it("does not start when going live fails, and says so", async () => {
      h.lifecycle.mockRejectedValue(new Error("down"));
      await arrive({ start: "dm", share: "1" });
      expect(store().started).toBe(false);
      expect(h.promptRoll).not.toHaveBeenCalled();
      expect(h.toastError).toHaveBeenCalled();
    });

    it("does not start the fight that took over the store while going live", async () => {
      h.lifecycle.mockImplementation(async () => {
        store().encounterId = "another-fight";
        return { effectFailures: [] };
      });
      await arrive({ start: "dm", share: "1" });
      expect(store().started).toBe(false);
      expect(h.promptRoll).not.toHaveBeenCalled();
    });

    // Bug caught: deciding before the row is read (or on the previous fight's row) and wiping a live lobby's rolls.
    it.each([
      ["not read yet", false, null],
      ["still the last fight's", true, { encounter_id: "other", is_running: true }],
    ])("waits while the live row is %s", async (_name, loaded, row) => {
      h.loaded.value = loaded;
      h.liveState.value = row;
      await arrive({ start: "dm", share: "1" });
      expect(h.lifecycle).not.toHaveBeenCalled();
      expect(store().started).toBe(false);

      h.loaded.value = true;
      h.liveState.value = null;
      await flushPromises();
      expect(store().started).toBe(true);
    });

    it("drops an intent it does not know without starting", async () => {
      await arrive({ start: "everyone" });
      expect(store().started).toBe(false);
      expect(h.replace).toHaveBeenCalledWith({ query: {} });
    });

    it("does nothing without the query", async () => {
      await arrive({});
      expect(store().started).toBe(false);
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

  describe("a lifecycle command that fails", () => {
    const offline = () => new FightRequestError("The server could not be reached. Check your connection.", null);
    const lastToast = () => h.toastError.mock.lastCall as [string, undefined, { action: { label: string; run: () => void } } | undefined];
    const tryAgain = async () => {
      lastToast()[2]!.action.run();
      await flushPromises();
    };
    const sent = () => h.lifecycle.mock.calls.map(([command]) => command.type);

    // Bug caught: "Edge Function returned a non-2xx status code", with no way on but to find the menu again.
    it("fails if a failed Go Live shows only transport words, or offers no retry", async () => {
      h.lifecycle.mockRejectedValueOnce(offline());
      await handlers(mountRunner()).handleGoLive();
      expect(lastToast()[0]).toBe("Couldn't share the fight with your players. The server could not be reached. Check your connection.");
      expect(lastToast()[2]?.action.label).toBe("Try again");
      await tryAgain();
      expect(sent()).toEqual(["go_live", "go_live"]);
    });

    // Bug caught: go_live on a live lobby blanks the rolls on the players' sheets.
    it("fails if Try again goes live twice on a fight that is already live", async () => {
      h.lifecycle.mockRejectedValueOnce(offline());
      await handlers(mountRunner()).handleGoLive();
      h.isLive.value = true;
      await tryAgain();
      expect(sent()).toEqual(["go_live"]);
    });

    it("fails if Try again after a failed Start fight only shares, and leaves the fight unstarted", async () => {
      h.lifecycle.mockRejectedValueOnce(offline());
      const store = useEncounterRunStore();
      store.encounterId = "enc1";
      store.combatants = [{ ...combatant("m"), initiative: null }];
      h.query.value = { start: "dm", share: "1" };
      mountRunner();
      await flushPromises();
      expect(store.started).toBe(false);
      await tryAgain();
      expect(store.started).toBe(true);
    });

    it("fails if Try again on a failed Stop sharing can turn sharing on", async () => {
      h.isLive.value = true;
      h.lifecycle.mockRejectedValueOnce(offline());
      await handlers(mountRunner()).handleGoLive();
      expect(lastToast()[0]).toMatch(/^Couldn't stop sharing with players\. /);
      h.isLive.value = false;
      await tryAgain();
      expect(sent()).toEqual(["go_private"]);
    });

    it.each([
      ["Abandon", "handleAbandon", "abandon", "Couldn't abandon the fight."],
      ["End combat", "handleEndCombat", "end_combat", "Couldn't end the fight."],
    ] as const)("fails if retrying %s asks the confirm again, or says nothing about what failed", async (_name, handler, type, what) => {
      h.lifecycle.mockRejectedValueOnce(offline());
      await handlers(mountRunner())[handler]();
      expect(lastToast()[0]).toBe(`${what} The server could not be reached. Check your connection.`);
      await tryAgain();
      expect(sent()).toEqual([type, type]);
      expect(h.confirm).toHaveBeenCalledTimes(1);
      expect(h.push).toHaveBeenCalledWith("/encounters/enc1");
    });

    it("fails if a Try again left on screen acts after the runner is gone", async () => {
      h.lifecycle.mockRejectedValueOnce(offline());
      const w = mountRunner();
      await handlers(w).handleAbandon();
      w.unmount();
      await tryAgain();
      expect(sent()).toEqual(["abandon"]);
    });
  });

  // #1437 t4
  describe("the side panel", () => {
    const store = () => useEncounterRunStore();
    const panel = (w: ReturnType<typeof mountRunner>) => w.findComponent({ name: "RunnerEntityDetail" });
    const shown = (w: ReturnType<typeof mountRunner>) => (panel(w).exists() ? panel(w).props("selectedId") : "closed");
    const pickInList = async (w: ReturnType<typeof mountRunner>, id: string) => {
      w.findComponent({ name: "RunnerCombatantList" }).vm.$emit("select", id);
      await flushPromises();
    };
    const nextTurn = async () => {
      store().nextTurn();
      await flushPromises();
    };

    beforeEach(() => {
      store().combatants = [{ ...combatant("a"), initiative: 20 }, { ...combatant("b"), initiative: 10 }, { ...combatant("c"), initiative: 5 }];
      store().started = true;
      store().round = 1;
      store().activeIndex = 0;
    });

    it("fails if Next Turn leaves the panel on the previous creature", async () => {
      const w = mountRunner();
      expect(shown(w)).toBe("a");
      expect(panel(w).props("closable")).toBe(false);
      await nextTurn();
      expect(shown(w)).toBe("b");
    });

    it("fails if a manual pick survives Next Turn, or offers no way back before it", async () => {
      const w = mountRunner();
      await pickInList(w, "c");
      expect(shown(w)).toBe("c");
      expect(panel(w).props("returnTo")).toBe("Name a");
      await nextTurn();
      expect(shown(w)).toBe("b");
    });

    it("fails if a pinned sheet moves with the turn", async () => {
      const w = mountRunner();
      await pickInList(w, "c");
      panel(w).vm.$emit("toggle-pin");
      await nextTurn();
      expect(shown(w)).toBe("c");
      expect(panel(w).props("status")).toBe("pinned");
      panel(w).vm.$emit("back-to-turn");
      await flushPromises();
      expect(shown(w)).toBe("b");
    });

    it("fails if pinning whoever acts offers a way back to their own turn", async () => {
      const w = mountRunner();
      panel(w).vm.$emit("toggle-pin");
      await flushPromises();
      expect(panel(w).props("status")).toBe("pinned");
      expect(panel(w).props("returnTo")).toBeNull();
    });

    it("fails if the quick-HP strip's row is selected by a turn change rather than a click", async () => {
      const w = mountRunner();
      await nextTurn();
      expect(w.findComponent({ name: "RunnerCombatantList" }).props("selectedId")).toBeNull();
    });

    it("fails if the panel opens by itself in the lobby", () => {
      store().started = false;
      store().round = 0;
      expect(shown(mountRunner())).toBe("closed");
    });

    it("fails if removing the shown combatant leaves an empty panel", async () => {
      const w = mountRunner();
      await pickInList(w, "c");
      store().combatants = store().combatants.filter((c) => c.instance_id !== "c");
      await flushPromises();
      expect(shown(w)).toBe("a");
    });

    it("fails if picking a combatant leaves an open trap on show, or the next turn does", async () => {
      const w = mountRunner();
      const openTrap = async () => {
        w.findComponent({ name: "RunnerDmTools" }).vm.$emit("update:selectedTrapId", "trap-1");
        await flushPromises();
      };
      await openTrap();
      expect(panel(w).props("selectedTrapId")).toBe("trap-1");
      expect(panel(w).props("selectedId")).toBeNull();
      await pickInList(w, "c");
      expect(panel(w).props("selectedTrapId")).toBeNull();
      await openTrap();
      await nextTurn();
      expect(panel(w).props("selectedTrapId")).toBeNull();
      expect(shown(w)).toBe("b");
    });

    // #1437: opening a trap cleared the selection, which released the Pin.
    it("fails if looking at a trap releases a pin, or closing it does not return to the pinned creature", async () => {
      const w = mountRunner();
      await pickInList(w, "c");
      panel(w).vm.$emit("toggle-pin");
      w.findComponent({ name: "RunnerDmTools" }).vm.$emit("update:selectedTrapId", "trap-1");
      await flushPromises();
      expect(panel(w).props("selectedTrapId")).toBe("trap-1");
      expect(panel(w).props("selectedId")).toBeNull();
      panel(w).vm.$emit("close");
      await flushPromises();
      expect(panel(w).props("selectedTrapId")).toBeNull();
      expect(shown(w)).toBe("c");
      expect(panel(w).props("status")).toBe("pinned");
    });

    // A pin set on a wide screen is still held after the window narrows; the trap must still be what the phone sheet shows.
    it("fails if a pinned creature covers a trap opened on the phone", async () => {
      const w = mountRunner();
      await pickInList(w, "c");
      panel(w).vm.$emit("toggle-pin");
      isMobile.value = true;
      await flushPromises();
      w.findComponent({ name: "RunnerToolsSheet" }).vm.$emit("update:selectedTrapId", "trap-1");
      await flushPromises();
      expect(panel(w).props("selectedTrapId")).toBe("trap-1");
      expect(panel(w).props("selectedId")).toBeNull();
    });

    it("fails if the phone sheet opens or closes on a turn change", async () => {
      isMobile.value = true;
      const sheet = () => document.body.querySelector("[data-testid=detail]");
      const w = mountRunner();
      await nextTurn();
      expect(sheet()).toBeNull();
      await pickInList(w, "c");
      await nextTurn();
      expect(shown(w)).toBe("c");
      expect(panel(w).props("status")).toBeUndefined();
    });
  });

  describe("Roll initiative again (#1437 t10)", () => {
    const BARS = [
      ["the classic bar", false, false, "RunnerTopBar"],
      ["the Play bar", false, true, "PlayBar"],
      ["the phone header", true, false, "RunnerPhoneHeader"],
    ] as const;

    it.each(BARS)("fails if %s does not reach the engine's reshuffle, or a cancelled confirm does", async (_name, mobile, map, bar) => {
      isMobile.value = mobile;
      canOpenBattleMap.value = map;
      const store = useEncounterRunStore();
      store.started = true;
      store.round = 1;
      const reshuffle = vi.spyOn(store, "reshuffleInitiative").mockImplementation(() => {});
      const w = mountRunner();
      const ask = async () => {
        w.findComponent({ name: bar }).vm.$emit("reroll-initiative");
        await flushPromises();
      };
      h.confirm.mockResolvedValue(false);
      await ask();
      expect(reshuffle).not.toHaveBeenCalled();
      h.confirm.mockResolvedValue(true);
      await ask();
      expect(reshuffle).toHaveBeenCalledTimes(1);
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
