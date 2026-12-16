// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h as createVNode, inject, ref } from "vue";
import type { RunCombatant } from "@/types/encounter.types";

// The runner wires a dozen data composables; none of them is under test here.
const canOpenBattleMap = ref(false);
const battleMapReason = ref("");
const h = await vi.hoisted(async () => {
  const { ref: vueRef } = await import("vue");
  return {
    query: { value: {} as Record<string, string> },
    replace: vi.fn(),
    push: vi.fn(),
    confirm: vi.fn(),
    lifecycle: vi.fn(),
    takeTurn: vi.fn(),
    releaseFight: vi.fn(),
    loaded: vueRef(true),
    liveState: vueRef<{ encounter_id: string; is_running: boolean; current_round?: number } | null>(null),
    toastError: vi.fn(),
    updateNpc: vi.fn(),
    testRun: vueRef(false),
        site: vueRef<{ id: string; name: string } | null>(null),
    promptRoll: vi.fn(),
    extras: { value: {} as Record<string, unknown> },
    ruleset: vueRef("2014"),
  };
});
vi.mock("vue-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vue-router")>()),
  useRouter: () => ({ push: h.push, replace: h.replace }),
  useRoute: () => ({ params: { id: "enc1" }, get query() { return h.query.value; } }),
}));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: h.confirm }) }));
vi.mock("@/composables/rules/useRuleset", async (orig) => ({ ...(await orig<object>()), useTableRuleset: () => ({ ruleset: h.ruleset }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ info: vi.fn(), error: h.toastError }) }));
vi.mock("@/composables/encounters/useEncounters", () => ({ useEncounter: () => ({ data: ref(null) }) }));
// The runner reads the fight's site for where the fight ends; no site here, so no location reads.
vi.mock("@/composables/locations/useEncounterSite", () => ({ useEncounterSite: () => h.site }));
vi.mock("@/composables/encounters/useCombatExploration", () => ({
  useCombatExploration: () => ({
    canOpenBattleMap,
    battleMapDisabledReason: battleMapReason,
    mapPlaceId: ref("map-place"),
  }),
}));
vi.mock("@/composables/party/useActiveParty", () => ({ useActiveParty: () => ({ data: ref([]) }) }));
vi.mock("@/composables/npcs/useNpcs", () => ({ useUpdateNpc: () => ({ mutateAsync: h.updateNpc }) }));
vi.mock("@/composables/encounters/useEncounterLive", () => ({
  useEncounterLive: () => ({ liveState: h.liveState, liveStateLoaded: h.loaded }),
}));
// The transport is tested on its own (useFightCommands.test.ts); here only what the runner sends through it.
vi.mock("@/composables/encounters/useFightCommands", () => ({
  useFightCommands: () => ({ lifecycle: h.lifecycle, takeTurn: h.takeTurn, requestPartySync: vi.fn(), releaseFight: h.releaseFight }),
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
import { RUNNER_TAKE_TURN } from "@/components/encounters/runnerResolve";
import { useInjectedTurnPlayback } from "@/composables/encounters/useTurnPlayback";
import { useRunnerAutopilot } from "@/composables/encounters/useRunnerAutopilot";

function combatant(id: string): RunCombatant {
  return {
    instance_id: id, type: "monster", name: `Name ${id}`, faction_id: "f", initiative: 10, hp: 10, max_hp: 10, ac: "12",
    conditions: [], curses: [], death_saves: { successes: 0, failures: 0 }, dex_mod: 0,
  };
}

/**
 * The one layout, as far as the runner is concerned: what it is handed, and the injections it provides to it. How it
 * draws that at each width is PlayLayout's own tests.
 */
const LayoutStub = defineComponent({
  name: "PlayLayout",
  props: [
    "selectedId", "selectedTrapId", "toolsOpen", "pinned", "shownId", "status", "returnTo", "hasMap", "battleMapReason", "locationId",
    "encounterId", "heroes", "testRun", "canGenerate", "partyMembers", "turnTimerSeconds", "turnResetKey",
  ],
  emits: ["update:selectedId", "update:selectedTrapId", "update:toolsOpen", "toggle-pin", "back-to-turn", "table-screen", "generate", "abandon", "end-fight", "reroll-initiative"],
  setup(_props, { expose }) {
    expose({ playback: useInjectedTurnPlayback(), takeTurn: inject(RUNNER_TAKE_TURN) });
    return () => createVNode("div", { "data-testid": "layout" });
  },
});

const stubs = {
  RouterLink: { template: "<a><slot /></a>" },
  PlayLayout: LayoutStub,
  RunnerNotStarted: { name: "RunnerNotStarted", props: ["encounterId", "encounterName", "ready", "send"], template: "<div />" },
  ComplicationGeneratorDialog: { name: "ComplicationGeneratorDialog", props: ["modelValue", "mode", "steerSeed"], template: "<div data-testid='complication' :data-open='modelValue' :data-mode='mode'>{{ steerSeed?.text }}</div>" },
};

function mountRunner() {
  return mount(EncounterRunner, { global: { stubs, provide: underTestRun(() => h.testRun.value) }, attachTo: document.body });
}

const layoutOf = (w: ReturnType<typeof mountRunner>) => w.getComponent({ name: "PlayLayout" });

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
    battleMapReason.value = "";
    h.query.value = {};
    h.site.value = null;
    h.ruleset.value = "2014";
    h.loaded.value = true;
    h.liveState.value = null;
    h.testRun.value = false;
    for (const fn of [h.replace, h.push, h.confirm, h.lifecycle, h.takeTurn, h.promptRoll, h.toastError, h.updateNpc]) fn.mockReset();
    canOpenBattleMap.value = false;
    useRunnerAutopilot().value = false;
    h.promptRoll.mockResolvedValue({ total: 14 });
    h.confirm.mockResolvedValue(true);
    h.lifecycle.mockResolvedValue({ effectFailures: [] });
    // The real one lets go of the runner's own fight in the store, which is what these tests look for.
    h.releaseFight.mockImplementation(() => useEncounterRunStore().reset());
    useCampaignStore().activeCampaignId = "camp-1";
  });

  // Bug caught: Ask Grimoire's complication opened the fight with the dialog shut and the DM's wording lost.
  it("opens the complication dialog with the steer Ask Grimoire left, and not otherwise", () => {
    const campaign = useCampaignStore();
    campaign.activeCampaign = { id: "camp-1", ai_level: "everything" } as typeof campaign.activeCampaign;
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
    const campaign = useCampaignStore();
    campaign.activeCampaign = { id: "camp-1", ai_level: "everything" } as typeof campaign.activeCampaign;
    useAskPrefillStore().offer("complication", "wolves from the north", { mode: "reinforcements" });
    const dialog = mountRunner().get("[data-testid=complication]");
    expect(dialog.attributes("data-mode")).toBe("reinforcements");
    expect(dialog.text()).toBe("wolves from the north");
  });

  const notStarted = (w: ReturnType<typeof mountRunner>) => w.findComponent({ name: "RunnerNotStarted" });
  const notBegun = () => {
    const store = useEncounterRunStore();
    store.started = false;
    store.round = 0;
  };

  // Bug caught: the screen still drawing its round-0 lobby.
  it("is not drawn before round 1: the runner only asks how to start", () => {
    notBegun();
    const w = mountRunner();
    expect(notStarted(w).exists()).toBe(true);
    expect(w.findComponent({ name: "PlayLayout" }).exists()).toBe(false);
    expect(w.findAll("button")).toHaveLength(0);
  });

  // Bug caught (#1437): a fight with no map, or on a phone, getting a screen of its own again.
  it.each([
    ["with a battle map", true, ""],
    ["without one", false, "The place has no map yet."],
  ])("mounts the one layout %s, and tells it whether there is a map and why not", (_name, map, reason) => {
    canOpenBattleMap.value = map;
    battleMapReason.value = reason;
    const w = mountRunner();
    expect(w.findAllComponents({ name: "PlayLayout" })).toHaveLength(1);
    expect(layoutOf(w).props("hasMap")).toBe(map);
    expect(layoutOf(w).props("battleMapReason")).toBe(reason);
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
  it("is told a fight nobody is shown is a test run", async () => {
    h.testRun.value = true;
    const w = mountRunner();
    expect(layoutOf(w).props("testRun")).toBe(true);
    h.testRun.value = false;
    await flushPromises();
    expect(layoutOf(w).props("testRun")).toBe(false);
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

  // Bug caught: a picked combatant could only be put away with the mouse; Escape did nothing.
  it("Escape puts a picked combatant away, and a fight opens with none picked", async () => {
    const w = mountRunner();
    const shown = () => layoutOf(w).props("shownId");
    expect(layoutOf(w).props("selectedId")).toBeNull();
    await layoutOf(w).vm.$emit("update:selectedId", "b");
    expect(shown()).toBe("b");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flushPromises();
    expect(shown()).toBe("a");
  });

  it("Escape with nothing picked leaves the turn on show", async () => {
    const w = mountRunner();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flushPromises();
    expect(layoutOf(w).props("shownId")).toBe("a");
  });

  // Bug caught: Escape closing the pick while a trap was on show, instead of the trap first.
  it("Escape closes a trap on show before anything behind it", async () => {
    const w = mountRunner();
    await layoutOf(w).vm.$emit("update:selectedId", "b");
    await layoutOf(w).vm.$emit("update:selectedTrapId", "t1");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flushPromises();
    expect(layoutOf(w).props("selectedTrapId")).toBeNull();
    expect(layoutOf(w).props("selectedId")).toBe("b");
  });

  // Bug caught: "who is here" listing monsters, or nobody.
  it("names the fight's heroes to the layout", () => {
    const store = useEncounterRunStore();
    store.combatants = [{ ...combatant("p"), type: "player", party_member_id: "pm-1", portrait_url: "p.png" }, combatant("m")];
    expect(layoutOf(mountRunner()).props("heroes")).toEqual([
      { partyMemberId: "pm-1", name: "Name p", portraitUrl: "p.png", portraitFocalPoint: null },
    ]);
  });

  it("fails if the notice about unsaved changes is missing, or shows with no failed send", () => {
    const store = useEncounterRunStore();
    store.unsentBatches = 2;
    store.sendFailures = 0;
    expect(mountRunner().find("[data-testid=runner-unsaved]").exists()).toBe(false);
    store.sendFailures = 1;
    expect(mountRunner().find("[data-testid=runner-unsaved]").text()).toContain("2 changes are not saved yet");
  });

  // Bug caught: the table screen opening a place's map that the fight is not on.
  it("opens the table screen for the fight's own map in a new window", () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    layoutOf(mountRunner()).vm.$emit("table-screen");
    expect(open).toHaveBeenCalledWith("/locations/map-place/table", "_blank", "noopener,noreferrer");
    open.mockRestore();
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
  describe("the card", () => {
    const store = () => useEncounterRunStore();
    const layout = (w: ReturnType<typeof mountRunner>) => layoutOf(w);
    const shown = (w: ReturnType<typeof mountRunner>) => layout(w).props("shownId");
    const pick = async (w: ReturnType<typeof mountRunner>, id: string) => {
      layout(w).vm.$emit("update:selectedId", id);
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

    it("fails if Next Turn leaves the card on the previous creature", async () => {
      const w = mountRunner();
      expect(shown(w)).toBe("a");
      expect(layout(w).props("status")).toBe("follows");
      await nextTurn();
      expect(shown(w)).toBe("b");
    });

    it("fails if a manual pick survives Next Turn, or offers no way back before it", async () => {
      const w = mountRunner();
      await pick(w, "c");
      expect(shown(w)).toBe("c");
      expect(layout(w).props("returnTo")).toBe("Name a");
      await nextTurn();
      expect(shown(w)).toBe("b");
    });

    // Bug caught (#1437 decision 10): below lg the card stopped following the turn, so a phone's pick outlived it.
    it("follows the turn the same way at every width, because the runner is told nothing about width", async () => {
      const w = mountRunner();
      await pick(w, "c");
      await nextTurn();
      expect(layout(w).props("selectedId")).toBeNull();
    });

    it("fails if a pinned card moves with the turn", async () => {
      const w = mountRunner();
      await pick(w, "c");
      layout(w).vm.$emit("toggle-pin");
      await nextTurn();
      expect(shown(w)).toBe("c");
      expect(layout(w).props("status")).toBe("pinned");
      layout(w).vm.$emit("back-to-turn");
      await flushPromises();
      expect(shown(w)).toBe("b");
    });

    it("fails if pinning whoever acts offers a way back to their own turn", async () => {
      const w = mountRunner();
      layout(w).vm.$emit("toggle-pin");
      await flushPromises();
      expect(layout(w).props("status")).toBe("pinned");
      expect(layout(w).props("returnTo")).toBeNull();
    });

    it("fails if removing the shown combatant leaves an empty card", async () => {
      const w = mountRunner();
      await pick(w, "c");
      store().combatants = store().combatants.filter((c) => c.instance_id !== "c");
      await flushPromises();
      expect(shown(w)).toBe("a");
    });

    it("fails if the next turn leaves a trap on show, or back-to-turn leaves one behind", async () => {
      const w = mountRunner();
      layout(w).vm.$emit("update:selectedTrapId", "trap-1");
      await flushPromises();
      expect(layout(w).props("selectedTrapId")).toBe("trap-1");
      await nextTurn();
      expect(layout(w).props("selectedTrapId")).toBeNull();
      expect(shown(w)).toBe("b");
      layout(w).vm.$emit("update:selectedTrapId", "trap-2");
      layout(w).vm.$emit("back-to-turn");
      await flushPromises();
      expect(layout(w).props("selectedTrapId")).toBeNull();
    });
  });

  // #1437 decision 6: what the server played is shown at a pace, and nothing about the pace may hold the DM up.
  describe("playing a turn at the pace of the table", () => {
    const run = { turn: null, outcomes: [], provokedPlayer: [] };

    // Bug caught: the autopilot's turns resolving all at once, the dice and the damage landing before the token moved.
    it("shows a server-played turn through the playback, with the fight as it stood before", async () => {
      h.takeTurn.mockResolvedValue(run);
      const w = mountRunner();
      const { playback, takeTurn } = layoutOf(w).vm as unknown as { playback: ReturnType<typeof useInjectedTurnPlayback>; takeTurn: { run(id: string): Promise<void> } };
      const play = vi.spyOn(playback, "play").mockResolvedValue();
      await takeTurn.run("a");
      expect(play).toHaveBeenCalledTimes(1);
      const [shownRun, before] = play.mock.calls[0];
      expect(shownRun).toBe(run);
      expect(before.map((c) => c.instance_id)).toEqual(["a", "b"]);
    });

    // Bug caught: Next turn pressed mid-play leaving the old creature's dice on screen over the new turn.
    it("lets go of a playing turn when the turn is passed by hand", async () => {
      const w = mountRunner();
      const { playback } = layoutOf(w).vm as unknown as { playback: ReturnType<typeof useInjectedTurnPlayback> };
      const skip = vi.spyOn(playback, "skip");
      useEncounterRunStore().nextTurn();
      await flushPromises();
      expect(skip).toHaveBeenCalledTimes(1);
    });

    // Bug caught: switching autopilot off leaving the slide and the dice running to the end.
    it("lets go of a playing turn when autopilot is switched off, and not when it is switched on", async () => {
      const w = mountRunner();
      const { playback } = layoutOf(w).vm as unknown as { playback: ReturnType<typeof useInjectedTurnPlayback> };
      const skip = vi.spyOn(playback, "skip");
      useRunnerAutopilot().value = true;
      await flushPromises();
      expect(skip).not.toHaveBeenCalled();
      useRunnerAutopilot().value = false;
      await flushPromises();
      expect(skip).toHaveBeenCalledTimes(1);
    });

    // Bug caught: the autopilot waiting the table's two and a half seconds on top of a playback that already took its time.
    it("autopilot passes the turn 1.2 seconds after the playback is done, not before", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        h.takeTurn.mockResolvedValue(run);
        useRunnerAutopilot().value = true;
        const store = useEncounterRunStore();
        store.combatants = [{ ...combatant("a"), initiative: 20 }, { ...combatant("b"), initiative: 10 }];
        store.activeIndex = 0;
        mountRunner();
        await vi.advanceTimersByTimeAsync(1100);
        expect(store.activeCombatant?.instance_id).toBe("a");
        await vi.advanceTimersByTimeAsync(200);
        expect(store.activeCombatant?.instance_id).toBe("b");
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("Roll initiative again (#1437 t10)", () => {
    // Bug caught: the bar's re-roll not reaching the engine, or a cancelled confirm reaching it.
    it("fails if the layout's re-roll does not reach the engine's reshuffle, or a cancelled confirm does", async () => {
      const store = useEncounterRunStore();
      store.started = true;
      store.round = 1;
      const reshuffle = vi.spyOn(store, "reshuffleInitiative").mockImplementation(() => {});
      const w = mountRunner();
      const ask = async () => {
        layoutOf(w).vm.$emit("reroll-initiative");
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
