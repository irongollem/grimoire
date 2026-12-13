// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { mount } from "@vue/test-utils";
import { defineComponent } from "vue";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { useAppUiStore } from "@/stores/ui/app";
import type { RunCombatant } from "@/types/encounter.types";
import PlayLayout from "./PlayLayout.vue";

function c(id: string, initiative: number): RunCombatant {
  return {
    instance_id: id, type: "monster", name: id, faction_id: "f", initiative, hp: 5, max_hp: 5, ac: "10",
    conditions: [], curses: [], death_saves: { successes: 0, failures: 0 }, dex_mod: 0, position: { x: 1, y: 1 },
  };
}

const PlayMapStub = defineComponent({
  name: "PlayMap",
  props: ["selectedId", "groupIds"],
  emits: ["select", "update:groupIds", "unplaced", "placed", "cancel-placing"],
  template: "<div data-testid='map' />",
});
const stubs = {
  PlayBar: true,
  PlayToolsSheet: defineComponent({ name: "PlayToolsSheet", emits: ["update:selectedTrapId"], template: "<i />" }), RunnerDueConditions: true, RunnerPendingEvents: true, ResizeHandle: true, PlayUnplacedTray: true,
  PlayInitiativeList: defineComponent({ emits: ["select"], template: "<button data-testid='pick-b' @click=\"$emit('select', 'b')\" />" }),
  PlayMap: PlayMapStub,
  PlayTurnCard: defineComponent({ name: "PlayTurnCard", emits: ["open-sheet", "back-to-start"], template: "<div data-testid='turn-card'><button data-testid='open' @click=\"$emit('open-sheet')\" /></div>" }),
  RunnerEntityDetail: defineComponent({
    name: "RunnerEntityDetail",
    props: ["selectedId", "status", "returnTo", "closable"],
    emits: ["back-to-turn", "toggle-pin", "close"],
    template: "<div data-testid='sheet' :data-status='status' :data-closable='closable'>{{ selectedId }}<button v-if='returnTo' data-testid='back-to-turn' @click=\"$emit('back-to-turn')\">{{ returnTo }}</button></div>",
  }),
};

function mountLayout() {
  const store = useEncounterRunStore();
  store.combatants = [c("a", 20), c("b", 10)];
  store.started = true;
  store.round = 1;
  const w = mount(PlayLayout, {
    props: {
      encounterId: "e1", heroes: [], testRun: false, canGenerate: false, turnTimerSeconds: null, turnResetKey: 0,
      partyMembers: [], pinned: false, selectedId: null, selectedTrapId: null, toolsOpen: false,
      "onUpdate:selectedId": (v: string | null) => w.setProps({ selectedId: v }),
      "onUpdate:selectedTrapId": (v: string | null) => w.setProps({ selectedTrapId: v }),
    },
    global: { stubs },
  });
  return { store, w };
}

describe("PlayLayout", () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  // #1125 decision 9: the Play screen is the whole window.
  it("takes the whole window while it is on screen and gives the app shell back when it goes", () => {
    const ui = useAppUiStore();
    const { w } = mountLayout();
    expect(ui.editorFocus).toBe(true);
    w.unmount();
    expect(ui.editorFocus).toBe(false);
  });

  // #1437: ringing the turn-taker at open made Escape a no-op (it fell straight back) and read as a selection nobody made.
  it("shows the turn card on whose turn it is and leaves the map's selection empty until the DM picks", () => {
    const { w } = mountLayout();
    expect(w.find("[data-testid=turn-card]").exists()).toBe(true);
    expect(w.find("[data-testid=sheet]").exists()).toBe(false);
    expect(w.findComponent(PlayMapStub).props("selectedId")).toBeNull();
  });

  it("a pick on the map goes through, and Esc's clearing it returns the map to no selection while the card follows the turn", async () => {
    const { w } = mountLayout();
    w.findComponent(PlayMapStub).vm.$emit("select", "b");
    await w.vm.$nextTick();
    expect(w.findComponent(PlayMapStub).props("selectedId")).toBe("b");
    w.findComponent(PlayMapStub).vm.$emit("select", null);
    await w.vm.$nextTick();
    expect(w.findComponent(PlayMapStub).props("selectedId")).toBeNull();
    expect(w.find("[data-testid=turn-card]").exists()).toBe(true);
  });

  it("sizes the initiative list only while someone is waiting in the tray, and shows a divider then", async () => {
    const { w } = mountLayout();
    expect(w.get("[data-testid=play-initiative-pane]").attributes("style")).toBeUndefined();
    expect(w.find("[data-testid=play-list-divider]").exists()).toBe(false);
    w.findComponent(PlayMapStub).vm.$emit("unplaced", [c("z", 1)]);
    await w.vm.$nextTick();
    expect(w.get("[data-testid=play-initiative-pane]").attributes("style")).toContain("height");
    expect(w.get("[role=separator]").attributes("aria-orientation")).toBe("horizontal");
  });

  it("picking someone else shows their sheet with a way back to the turn", async () => {
    const { w } = mountLayout();
    await w.get("[data-testid=pick-b]").trigger("click");
    expect(w.get("[data-testid=sheet]").text()).toContain("b");
    expect(w.find("[data-testid=turn-card]").exists()).toBe(false);
    await w.get("[data-testid=back-to-turn]").trigger("click");
    expect(w.find("[data-testid=turn-card]").exists()).toBe(true);
  });

  it("a token picked on the map is the one the column shows", async () => {
    const { w } = mountLayout();
    w.findComponent(PlayMapStub).vm.$emit("select", "b");
    await w.vm.$nextTick();
    expect(w.get("[data-testid=sheet]").text()).toContain("b");
  });

  it("the turn card's full sheet opens the turn-taker's sheet, and the link goes back to the card", async () => {
    const { w } = mountLayout();
    await w.get("[data-testid=open]").trigger("click");
    expect(w.get("[data-testid=sheet]").text()).toContain("a");
    await w.get("[data-testid=back-to-turn]").trigger("click");
    expect(w.find("[data-testid=turn-card]").exists()).toBe(true);
  });

  it("the turn moving on drops a group and shows the next one's card", async () => {
    const { store, w } = mountLayout();
    w.findComponent(PlayMapStub).vm.$emit("update:groupIds", ["a", "b"]);
    await w.vm.$nextTick();
    expect(w.findComponent(PlayMapStub).props("groupIds")).toEqual(["a", "b"]);
    store.nextTurn();
    await w.vm.$nextTick();
    expect(w.findComponent(PlayMapStub).props("groupIds")).toEqual([]);
    expect(w.findComponent(PlayMapStub).props("selectedId")).toBeNull();
    expect(w.find("[data-testid=turn-card]").exists()).toBe(true);
  });

  // #1437 t4: the runner owns the pick, so a sheet held with Pin stays over the next turn's card.
  it("fails if a pinned sheet is replaced by the next turn's card", async () => {
    const { store, w } = mountLayout();
    await w.setProps({ selectedId: "a", pinned: true });
    store.nextTurn();
    await w.vm.$nextTick();
    expect(w.find("[data-testid=turn-card]").exists()).toBe(false);
    expect(w.get("[data-testid=sheet]").text()).toContain("a");
    expect(w.get("[data-testid=sheet]").attributes("data-status")).toBe("pinned");
    expect(w.emitted("update:selectedId")).toBeUndefined();
  });

  it("fails if a click on empty floor releases a pinned sheet", async () => {
    const { w } = mountLayout();
    await w.setProps({ selectedId: "b", pinned: true });
    w.findComponent(PlayMapStub).vm.$emit("select", null);
    await w.vm.$nextTick();
    expect(w.emitted("update:selectedId")).toBeUndefined();
  });

  // #1437: opening a trap cleared the selection, which released the Pin.
  it("fails if looking at a trap releases a pinned sheet, or closing or clicking away from it does not return to it", async () => {
    const { w } = mountLayout();
    await w.setProps({ selectedId: "b", pinned: true });
    const openTrap = async () => {
      w.findComponent({ name: "PlayToolsSheet" }).vm.$emit("update:selectedTrapId", "t1");
      await w.vm.$nextTick();
    };
    await openTrap();
    w.findComponent({ name: "RunnerEntityDetail" }).vm.$emit("close");
    await w.vm.$nextTick();
    expect(w.props("selectedTrapId")).toBeNull();
    expect(w.get("[data-testid=sheet]").text()).toContain("b");
    await openTrap();
    w.findComponent(PlayMapStub).vm.$emit("select", null);
    await w.vm.$nextTick();
    expect(w.props("selectedTrapId")).toBeNull();
    expect(w.emitted("update:selectedId")).toBeUndefined();
  });

  it("fails if looking at a trap keeps a passing pick", async () => {
    const { w } = mountLayout();
    await w.get("[data-testid=pick-b]").trigger("click");
    w.findComponent({ name: "PlayToolsSheet" }).vm.$emit("update:selectedTrapId", "t1");
    await w.vm.$nextTick();
    expect(w.props("selectedId")).toBeNull();
  });

  // #1437 item 15: a pin on the turn-taker is held in `selectedId`, and the map read that as the DM ringing a token.
  it("fails if pinning the turn-taker rings its token on the map, or unpinning drops the card", async () => {
    const { w } = mountLayout();
    await w.setProps({ selectedId: "a", pinned: true });
    expect(w.find("[data-testid=turn-card]").exists()).toBe(true);
    expect(w.findComponent(PlayMapStub).props("selectedId")).toBeNull();
    await w.setProps({ selectedId: null, pinned: false });
    expect(w.find("[data-testid=turn-card]").exists()).toBe(true);
    expect(w.findComponent(PlayMapStub).props("selectedId")).toBeNull();
  });

  it("fails if, after a turn change, unpinning leaves no card or rings the new turn-taker", async () => {
    const { store, w } = mountLayout();
    await w.setProps({ selectedId: "a", pinned: true });
    store.nextTurn();
    await w.vm.$nextTick();
    expect(w.get("[data-testid=sheet]").text()).toContain("a");
    expect(w.findComponent(PlayMapStub).props("selectedId")).toBe("a");
    await w.setProps({ selectedId: null, pinned: false });
    expect(w.find("[data-testid=turn-card]").exists()).toBe(true);
    expect(w.findComponent(PlayMapStub).props("selectedId")).toBeNull();
  });

  it("fails if unpinning another combatant does not go back to following the turn", async () => {
    const { w } = mountLayout();
    await w.setProps({ selectedId: "b", pinned: true });
    expect(w.get("[data-testid=sheet]").text()).toContain("b");
    await w.setProps({ selectedId: null, pinned: false });
    expect(w.find("[data-testid=turn-card]").exists()).toBe(true);
  });
});
