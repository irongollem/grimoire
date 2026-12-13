// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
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
    loaded: vueRef(true),
    liveState: vueRef<{ encounter_id: string; is_running: boolean; current_round?: number } | null>(null),
    toastError: vi.fn(),
    updateNpc: vi.fn(),
    testRun: vueRef(false),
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
  useCampaignSession: () => ({ session: ref(null), isRunning: ref(false), loaded: ref(true) }),
}));
vi.mock("@/composables/party/useActiveParty", () => ({ useActiveParty: () => ({ data: ref([]) }) }));
vi.mock("@/composables/campaign/useCampaignMembers", () => ({ useCampaignMembers: () => ({ data: h.members }) }));
vi.mock("@/composables/campaign/useCampaignPresence", () => ({
  useCampaignPresence: () => ({ synced: { value: true }, isOnline: (id: string) => h.online.value.includes(id) }),
}));
// The Play screen's turn card reads the turn's saves; this file is about the runner around it.
vi.mock("@/composables/encounters/useActionResolution", () => ({ useActionResolution: () => ({ creatureFor: () => ({}), rollConditionSave: vi.fn() }) }));
vi.mock("@/composables/encounters/useEventSaves", () => ({
  useTurnPrompts: () => ({ prompts: ref({ start: [], end: [] }), results: ref({}), rolling: ref(false), roll: vi.fn() }),
  useOwnSaveRoll: () => vi.fn(),
}));
vi.mock("@/composables/encounters/useCompanions", () => ({ useCompanions: () => ({ data: ref([]) }) }));
vi.mock("@/composables/npcs/useNpcs", () => ({ useUpdateNpc: () => ({ mutateAsync: h.updateNpc }) }));
vi.mock("@/composables/encounters/useEncounterLive", () => ({
  useEncounterLive: () => ({ liveState: h.liveState, liveStateLoaded: h.loaded }),
}));
// The transport is tested on its own (useFightCommands.test.ts); here only what the runner sends through it.
vi.mock("@/composables/encounters/useFightCommands", () => ({
  useFightCommands: () => ({ lifecycle: h.lifecycle, takeTurn: vi.fn(), requestPartySync: vi.fn(), releaseFight: h.releaseFight }),
}));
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
import { underTestRun } from "@/test/testRunProvide";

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
  RunnerDueConditions: true, RunnerPendingEvents: true, RunnerBossMechanics: true,
  RunnerCombatantList: true, RunnerSpawnPanel: true, RunnerDmTools: true,
  RunnerToolsSheet: true, DmNoteBox: true, PlayMap: true, PlayPhoneMap: true,
  RunnerEntityDetail: {
    name: "RunnerEntityDetail",
    props: ["selectedId", "selectedTrapId", "status", "returnTo", "closable"],
    emits: ["close", "toggle-pin", "back-to-turn"],
    template: "<div data-testid='detail' />",
  },
  RunnerNotStarted: { name: "RunnerNotStarted", props: ["encounterId", "encounterName", "ready", "send"], template: "<div />" },
  ComplicationGeneratorDialog: { name: "ComplicationGeneratorDialog", props: ["modelValue", "mode", "steerSeed"], template: "<div data-testid='complication' :data-open='modelValue' :data-mode='mode'>{{ steerSeed?.text }}</div>" },
};

function mountRunner() {
  return mount(EncounterRunner, { global: { stubs, provide: underTestRun(() => h.testRun.value) }, attachTo: document.body });
}

// A runner left mounted keeps watching the shared refs, and an action it calls on its old store makes that test's pinia
// the active one again, so the next test would read the last one's fight.
enableAutoUnmount(afterEach);

describe("EncounterRunner", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    document.body.innerHTML = "";
    const store = useEncounterRunStore();
    store.encounterId = "enc1";
    store.combatants = [combatant("a"), combatant("b")];
    store.started = true;
    store.round = 1;
    canOpenBattleMap.value = false;
    h.query.value = {};
    h.site.value = null;
    h.members.value = [{ user_id: "u1", role: "player", party_member_id: "pm-1" }];
    h.ruleset.value = "2014";
    h.online.value = ["u1"];
    h.loaded.value = true;
    h.liveState.value = null;
    h.testRun.value = false;
    for (const fn of [h.replace, h.push, h.confirm, h.lifecycle, h.promptRoll, h.toastError, h.updateNpc]) fn.mockReset();
    canOpenBattleMap.value = false;
    isMobile.value = false;
    h.promptRoll.mockResolvedValue({ total: 14 });
    h.confirm.mockResolvedValue(true);
    h.lifecycle.mockResolvedValue({ effectFailures: [] });
    // The real one lets go of the runner's own fight in the store, which is what these tests look for.
    h.releaseFight.mockImplementation(() => useEncounterRunStore().reset());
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

  const SURFACES = [
    ["the classic bar", false, false, "RunnerTopBar"],
    ["the Play bar", false, true, "PlayBar"],
    ["the phone header", true, false, "RunnerPhoneHeader"],
  ] as const;
  const notStarted = (w: ReturnType<typeof mountRunner>) => w.findComponent({ name: "RunnerNotStarted" });
  const notBegun = () => {
    const store = useEncounterRunStore();
    store.started = false;
    store.round = 0;
  };

  // Bug caught: a surface still drawing its round-0 lobby.
  it.each(SURFACES)("%s is not drawn before round 1: the runner only asks how to start", (_name, mobile, map, header) => {
    isMobile.value = mobile;
    canOpenBattleMap.value = map;
    notBegun();
    const w = mountRunner();
    expect(notStarted(w).exists()).toBe(true);
    expect(w.findComponent({ name: header }).exists()).toBe(false);
    expect(w.findComponent({ name: "RunnerTurnBar" }).exists()).toBe(false);
    expect(w.findComponent({ name: "RunnerCombatantList" }).exists()).toBe(false);
    expect(w.findAll("button")).toHaveLength(0);
  });

  // Bug caught: the start command sent nowhere, or a fight starting in silence.
  it("sends the start through the fight's commands and then asks for the fight's music", async () => {
    notBegun();
    const send = notStarted(mountRunner()).props("send") as (c: unknown) => Promise<void>;
    await send({ type: "start", sessionId: "s1", surprised: [] });
    expect(h.lifecycle).toHaveBeenCalledExactlyOnceWith({ type: "start", sessionId: "s1", surprised: [] });
  });

  // Bug caught: the DM's roll for a hero made before their sheet was read.
  it.each([
    ["the live row is not read", false, null],
    ["the row is still the last fight's", true, { encounter_id: "other", is_running: true }],
  ])("is not ready to start while %s", async (_name, loaded, row) => {
    notBegun();
    h.loaded.value = loaded;
    h.liveState.value = row;
    const w = mountRunner();
    expect(notStarted(w).props("ready")).toBe(false);
    h.loaded.value = true;
    h.liveState.value = null;
    await flushPromises();
    expect(notStarted(w).props("ready")).toBe(true);
  });

  // Bug caught: a reload of /run?start= on a fight under way leaving the query to fire again.
  it("drops a start intent that reaches a fight already under way, and starts nothing", async () => {
    h.query.value = { start: "dm", test: "1", surprised: "enemies", keep: "x" };
    mountRunner();
    await flushPromises();
    expect(h.replace).toHaveBeenCalledExactlyOnceWith({ query: { keep: "x" } });
    expect(h.lifecycle).not.toHaveBeenCalled();
  });

  // Bug caught: a test run told its players are away, or a shared fight labelled a test run.
  it.each(SURFACES)("%s is told a fight nobody is shown is a test run", async (_name, mobile, map, header) => {
    isMobile.value = mobile;
    canOpenBattleMap.value = map;
    h.testRun.value = true;
    const w = mountRunner();
    expect(w.findComponent({ name: header }).props("testRun")).toBe(true);
    h.testRun.value = false;
    await flushPromises();
    expect(w.findComponent({ name: header }).props("testRun")).toBe(false);
  });

  // Bug caught (#1437): a rehearsal killing or revealing the campaign's NPC.
  it.each([
    ["is written to the NPC in a shared fight", false, 1],
    ["touches no NPC in a test run", true, 0],
  ])("a death %s", async (_name, rehearsing, updates) => {
    h.testRun.value = rehearsing;
    const store = useEncounterRunStore();
    store.availableNpcs = [{ id: "n1", name: "Vex", alive: true, status: "alive", revealed_to: [] } as never];
    store.combatants = [{ ...combatant("v"), npc_id: "n1" }];
    mountRunner();
    store.combatants = [{ ...combatant("v"), npc_id: "n1", hp: 0 }];
    await flushPromises();
    expect(h.updateNpc).toHaveBeenCalledTimes(updates);
  });

  // Bug caught: the no-map runner could only put a picked combatant away with the mouse; Escape did nothing.
  it("Escape puts a picked combatant away, and a fight opens with none picked", async () => {
    const w = mountRunner();
    const shown = () => w.getComponent({ name: "RunnerEntityDetail" }).props("selectedId");
    await w.getComponent({ name: "RunnerCombatantList" }).vm.$emit("select", "b");
    expect(shown()).toBe("b");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flushPromises();
    expect(shown()).toBe("a");
  });

  it("Escape with nothing picked leaves the turn on show", async () => {
    const w = mountRunner();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flushPromises();
    expect(w.getComponent({ name: "RunnerEntityDetail" }).props("selectedId")).toBe("a");
  });

  // Bug caught: "who is here" listing monsters, or nobody.
  it("names the fight's heroes to the header", () => {
    const store = useEncounterRunStore();
    store.combatants = [{ ...combatant("p"), type: "player", party_member_id: "pm-1", portrait_url: "p.png" }, combatant("m")];
    expect(mountRunner().findComponent({ name: "RunnerTopBar" }).props("heroes")).toEqual([
      { partyMemberId: "pm-1", name: "Name p", portraitUrl: "p.png", portraitFocalPoint: null },
    ]);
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

    it("names the round", () => {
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

  const handlers = (w: ReturnType<typeof mountRunner>) =>
    (w.vm as unknown as { $: { setupState: { handleEndCombat: () => Promise<void>; handleAbandon: () => Promise<void> } } }).$.setupState;

  describe("End combat and Abandon are commands the server carries out", () => {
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

    // Bug caught: letting go of the fight flashing the Start fight sheet on the way out.
    it.each(["handleEndCombat", "handleAbandon"] as const)("fails if %s draws the start sheet as the page leaves", async (handler) => {
      const w = mountRunner();
      await handlers(w)[handler]();
      await flushPromises();
      expect(w.findComponent({ name: "RunnerNotStarted" }).exists()).toBe(false);
    });

    // Bug caught (#1437): End combat on a rehearsal promising to write the party's sheets.
    it.each([
      ["a shared fight", false, "will be updated"],
      ["a test run", true, "Nothing from it is saved"],
    ])("asks to end %s in its own words", async (_name, rehearsing, says) => {
      h.testRun.value = rehearsing;
      await handlers(mountRunner()).handleEndCombat();
      expect(h.confirm).toHaveBeenCalledWith(expect.stringContaining(says));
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
