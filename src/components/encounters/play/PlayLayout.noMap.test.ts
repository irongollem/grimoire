// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { defineComponent } from "vue";
import { useEncounterRunStore } from "@/stores/encounterRun";
import PlayLayout from "./PlayLayout.vue";
import { DetailStub, RosterStub, hostOf, monster } from "./playLayoutHarness";

// The map is a module of its own that a no-map fight must never download; the factory below runs only if it is imported.
const loaded = vi.hoisted(() => ({ count: 0 }));
vi.mock("./PlayMap.vue", async () => {
  loaded.count += 1;
  const { defineComponent: define } = await import("vue");
  return { __esModule: true, default: define({ name: "PlayMap", template: "<div data-testid='map' />" }) };
});
vi.mock("@/composables/useBreakpoint", async (importOriginal) => {
  const { ref } = await import("vue");
  return { ...(await importOriginal<typeof import("@/composables/useBreakpoint")>()), useIsMobile: () => ref(false), useAbove: () => ref(true) };
});

// The group's actions are the group's own tests; here only that the layout shares one selection.
vi.mock("@/composables/encounters/useRunnerCombatant", () => ({ useCombatantDamage: () => ({ damageCombatant: vi.fn() }) }));
vi.mock("@/composables/encounters/useRunnerConditions", () => ({ useCombatantConditions: () => ({ conditionsOf: () => [], applyConditionTo: vi.fn() }) }));

const stubs = {
  PlayBar: true, PlayToolsSheet: true, PlayTurnBar: true, RunnerDueConditions: true, RunnerPendingEvents: true, RunnerBossMechanics: true,
  PlayUnplacedTray: true, ResizeHandle: true,
  RunnerChooseMapDialog: defineComponent({ name: "RunnerChooseMapDialog", props: ["open", "encounterId"], template: "<i data-testid='choose-map' :data-open='open' />" }),
  PlayRoster: RosterStub,
  RunnerEntityDetail: DetailStub,
};

enableAutoUnmount(afterEach);

describe("PlayLayout without a battle map", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    const store = useEncounterRunStore();
    store.combatants = [monster("a", 20), monster("b", 10)];
    store.started = true;
    store.round = 1;
  });

  function mountNoMap(battleMapReason = "") {
    return mount(hostOf(PlayLayout), { props: { hasMap: false, battleMapReason }, global: { stubs }, attachTo: document.body });
  }

  // Bug caught: a no-map fight still downloading and mounting the map and its toolbelt.
  it("never loads the map module, and draws no left column, toolbelt or tray", async () => {
    const w = mountNoMap();
    await flushPromises();
    expect(loaded.count).toBe(0);
    expect(w.find("[data-testid=map]").exists()).toBe(false);
    expect(w.find("aside[aria-label=Initiative]").exists()).toBe(false);
    expect(w.findComponent({ name: "PlayUnplacedTray" }).exists()).toBe(false);
  });

  // Bug caught: the roster squeezed into a 16rem column beside nothing.
  it("puts the roster in the centre at full width, with the card following the turn", async () => {
    const w = mountNoMap();
    await flushPromises();
    expect(w.find("main [data-testid=play-centre-roster] [data-testid=roster]").exists()).toBe(true);
    expect(w.get("aside[aria-label=Detail] [data-testid=card]").attributes("data-shown")).toBe("a");
  });

  it("says there is no battle map and offers Choose a map; a known reason stays off the line", async () => {
    const w = mountNoMap("The place has no map yet.");
    await flushPromises();
    const line = w.get("[data-testid=play-no-map]");
    expect(line.text()).toContain("No battle map for this fight");
    // The line stays one short sentence; the reason is a quiet line under it, because a touch screen has no tooltip.
    expect(line.text()).toBe("No battle map for this fight · Choose a map");
    expect(w.get("[data-testid=play-no-map-reason]").text()).toBe("The place has no map yet.");
    expect(w.get("[data-testid=choose-map]").attributes("data-open")).toBe("false");
    await line.get("button").trigger("click");
    expect(w.get("[data-testid=choose-map]").attributes("data-open")).toBe("true");
  });

  it("without a reason the line carries only the way to choose one", async () => {
    const w = mountNoMap();
    await flushPromises();
    expect(w.find("[data-testid=play-no-map-reason]").exists()).toBe(false);
    await flushPromises();
    expect(w.get("[data-testid=play-no-map]").text()).toBe("No battle map for this fight · Choose a map");
  });
});
