// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { defineComponent } from "vue";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { useSoundboardUiStore } from "@/stores/ui/soundboard";
import PlayLayout from "./PlayLayout.vue";
import { DetailStub, RosterStub, hostOf, monster } from "./playLayoutHarness";

const width = vi.hoisted(() => ({ phone: { value: false }, wide: { value: true } }));
vi.mock("@/composables/useBreakpoint", async (importOriginal) => {
  const { ref: r } = await import("vue");
  width.phone = r(false);
  width.wide = r(true);
  return { ...(await importOriginal<typeof import("@/composables/useBreakpoint")>()), useIsMobile: () => width.phone, useAbove: () => width.wide };
});
vi.mock("./PlayMap.vue", async () => {
  const { defineComponent: define } = await import("vue");
  return {
    __esModule: true,
    default: define({
      name: "PlayMap",
      props: ["selectedId", "groupIds"],
      emits: ["select", "update:groupIds", "unplaced", "placed", "cancel-placing", "rooms", "update:view"],
      template: "<div data-testid='map' />",
    }),
  };
});

// The group's actions are the group's own tests; here only that the layout shares one selection.
vi.mock("@/composables/encounters/useRunnerCombatant", () => ({ useCombatantDamage: () => ({ damageCombatant: vi.fn() }) }));
vi.mock("@/composables/encounters/useRunnerConditions", () => ({ useCombatantConditions: () => ({ conditionsOf: () => [], applyConditionTo: vi.fn() }) }));

const stubs = {
  PlayBar: defineComponent({ name: "PlayBar", props: ["hasMap", "toolsOpen"], emits: ["tools"], template: "<button data-testid='tools' @click=\"$emit('tools')\" />" }),
  PlayToolsSheet: defineComponent({ name: "PlayToolsSheet", props: ["open"], emits: ["update:selectedTrapId", "update:open"], template: "<i data-testid='sheet' :data-open='open' />" }),
  PlayTurnBar: defineComponent({ name: "PlayTurnBar", emits: ["open-active", "next", "prev"], template: "<button data-testid='turn-bar' @click=\"$emit('open-active')\" />" }),
  GroupActionBar: defineComponent({ name: "GroupActionBar", props: ["targets"], emits: ["clear", "stop"], template: "<div data-testid='group-bar'>{{ targets.map((t) => t.id).join(',') }}</div>" }),
  RunnerDueConditions: true, RunnerPendingEvents: true, RunnerBossMechanics: true, ResizeHandle: true, PlayUnplacedTray: true, RunnerChooseMapDialog: true,
  PlayRoster: RosterStub,
  RunnerEntityDetail: DetailStub,
};

const Host = hostOf(PlayLayout);

function mountHost(props: { hasMap?: boolean; battleMapReason?: string } = {}) {
  const store = useEncounterRunStore();
  store.combatants = [monster("a", 20), monster("b", 10), monster("c", 5)];
  store.started = true;
  store.round = 1;
  return { store, w: mount(Host, { props, global: { stubs }, attachTo: document.body }) };
}

async function ready<T extends { vm: { $nextTick: () => Promise<void> } }>(w: T) {
  await flushPromises();
  await w.vm.$nextTick();
}

const map = (w: ReturnType<typeof mountHost>["w"]) => w.findComponent({ name: "PlayMap" });
const card = (w: ReturnType<typeof mountHost>["w"]) => w.find("[data-testid=card]");
const bodyCard = () => document.body.querySelector("[data-testid=play-card-full] [data-testid=card]");

enableAutoUnmount(afterEach);

describe("PlayLayout", () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = "";
    setActivePinia(createPinia());
    width.phone.value = false;
    width.wide.value = true;
  });

  describe("from lg: roster left, map in the middle, a column card that follows the turn", () => {
    it("draws the roster in the left aside, the map in the centre and the turn-taker's card in a column", async () => {
      const { w } = mountHost();
      await ready(w);
      expect(w.find("aside[aria-label=Initiative] [data-testid=roster]").exists()).toBe(true);
      expect(w.find("main [data-testid=map]").exists()).toBe(true);
      expect(w.get("aside[aria-label=Detail] [data-testid=card]").attributes("data-shown")).toBe("a");
      expect(w.find("[data-slip]").exists()).toBe(false);
    });

    // Bug caught: the card going blank (or sticking) when the turn moves on with nothing picked.
    it("follows the turn while nobody is picked, and the map's selection stays empty", async () => {
      const { store, w } = mountHost();
      await ready(w);
      expect(map(w).props("selectedId")).toBeNull();
      store.nextTurn();
      await ready(w);
      expect(card(w).attributes("data-shown")).toBe("b");
      expect(map(w).props("selectedId")).toBeNull();
    });

    // Bug caught (#1437 decision 10): a second click on the picked row toggling the pick off, or re-picking it.
    it("clicking the picked row again keeps the pick and says nothing", async () => {
      const { w } = mountHost();
      await ready(w);
      await w.get("[data-testid=row-b]").trigger("click");
      expect(card(w).attributes("data-shown")).toBe("b");
      const picks = () => (w.vm as unknown as { follow: { selectedId: { value: string | null } } }).follow.selectedId.value;
      expect(picks()).toBe("b");
      await w.get("[data-testid=row-b]").trigger("click");
      expect(picks()).toBe("b");
      expect(card(w).attributes("data-shown")).toBe("b");
    });

    it("a pick shows its card with a way back to the turn, and closing it goes back to the turn", async () => {
      const { w } = mountHost();
      await ready(w);
      await w.get("[data-testid=row-c]").trigger("click");
      expect(card(w).attributes("data-status")).toBe("picked");
      await w.get("[data-testid=back-to-turn]").trigger("click");
      expect(card(w).attributes("data-shown")).toBe("a");
    });

    // Bug caught: the column card getting a close button that leaves the turn card with nothing to close.
    it("offers no close while the card only follows the turn", async () => {
      const { w } = mountHost();
      await ready(w);
      expect(card(w).attributes("data-closable")).toBe("false");
      await w.get("[data-testid=row-b]").trigger("click");
      expect(card(w).attributes("data-closable")).toBe("true");
    });

    // Bug caught: a pin on whoever's turn it was ringing their token on the map, which is not a pick.
    it("a pin holds the card across the turn, and a pin on the turn-taker rings nothing on the map", async () => {
      const { store, w } = mountHost();
      await ready(w);
      await w.get("[data-testid=row-a]").trigger("click");
      (w.vm as unknown as { follow: { togglePin: () => void } }).follow.togglePin();
      await ready(w);
      expect(map(w).props("selectedId")).toBeNull();
      store.nextTurn();
      await ready(w);
      expect(card(w).attributes("data-shown")).toBe("a");
      expect(card(w).attributes("data-status")).toBe("pinned");
      expect(map(w).props("selectedId")).toBe("a");
    });

    // Bug caught (#1437): opening a trap released the pin, and closing it did not return to it.
    it("a trap in view hides the creature, and closing it returns to what was behind it", async () => {
      const { w } = mountHost();
      await ready(w);
      await w.get("[data-testid=row-b]").trigger("click");
      (w.vm as unknown as { follow: { togglePin: () => void } }).follow.togglePin();
      await ready(w);
      w.findComponent({ name: "PlayToolsSheet" }).vm.$emit("update:selectedTrapId", "t1");
      await ready(w);
      expect(card(w).attributes("data-trap")).toBe("t1");
      expect(card(w).attributes("data-shown")).toBeUndefined();
      await w.get("[data-testid=close]").trigger("click");
      expect(card(w).attributes("data-shown")).toBe("b");
      expect(card(w).attributes("data-status")).toBe("pinned");
    });

    // Bug caught: a trap left open when another creature is picked, so the card kept showing the trap.
    it("picking a creature puts an open trap away, and looking at a trap drops a passing pick", async () => {
      const { w } = mountHost();
      await ready(w);
      await w.get("[data-testid=row-c]").trigger("click");
      w.findComponent({ name: "PlayToolsSheet" }).vm.$emit("update:selectedTrapId", "t1");
      await ready(w);
      expect((w.vm as unknown as { follow: { selectedId: { value: string | null } } }).follow.selectedId.value).toBeNull();
      await w.get("[data-testid=row-b]").trigger("click");
      expect(card(w).attributes("data-trap")).toBeUndefined();
      expect(card(w).attributes("data-shown")).toBe("b");
    });

    it("a click on empty floor releases a passing pick but never a pin", async () => {
      const { w } = mountHost();
      await ready(w);
      await w.get("[data-testid=row-b]").trigger("click");
      map(w).vm.$emit("select", null);
      await ready(w);
      expect(card(w).attributes("data-shown")).toBe("a");
      await w.get("[data-testid=row-b]").trigger("click");
      (w.vm as unknown as { follow: { togglePin: () => void } }).follow.togglePin();
      await ready(w);
      map(w).vm.$emit("select", null);
      await ready(w);
      expect(card(w).attributes("data-shown")).toBe("b");
    });
  });

  describe("one selection", () => {
    // Bug caught: the map keeping its own group, so a Shift-pick showed nothing in the list and the bar acted on nobody.
    it("a group picked on the map shows the action bar and is the set the roster's checkboxes show", async () => {
      const { w } = mountHost();
      await ready(w);
      expect(w.find("[data-testid=group-bar]").exists()).toBe(false);
      map(w).vm.$emit("update:groupIds", ["a", "c"]);
      await ready(w);
      expect(w.get("[data-testid=group-bar]").text()).toBe("a,c");
      expect(w.get("[data-testid=roster]").attributes("data-picked")).toBe("a,c");
      expect(map(w).props("groupIds")).toEqual(["a", "c"]);
      expect(w.get("[data-testid=group-bar]").element.closest("[data-slip]")).not.toBeNull();
    });

    // Bug caught: a turn change clearing the group the DM was about to hit.
    it("a turn change keeps the group, and a creature that leaves the fight is pruned from it", async () => {
      const { store, w } = mountHost();
      await ready(w);
      map(w).vm.$emit("update:groupIds", ["a", "b"]);
      await ready(w);
      store.nextTurn();
      await ready(w);
      expect(map(w).props("groupIds")).toEqual(["a", "b"]);
      store.combatants = store.combatants.filter((c) => c.instance_id !== "b");
      await ready(w);
      expect(w.get("[data-testid=roster]").attributes("data-picked")).toBe("a");
      expect(w.find("[data-testid=group-bar]").exists()).toBe(false);
      expect(map(w).props("groupIds")).toEqual([]);
    });
  });

  describe("md to lg: the card is a slip over the roster", () => {
    beforeEach(() => {
      width.wide.value = false;
    });

    // Bug caught: three columns at 768 px, leaving 192 px of map.
    it("opens no card until a pick, then draws it inside data-slip with no column beside the map", async () => {
      const { w } = mountHost();
      await ready(w);
      expect(card(w).exists()).toBe(false);
      expect(w.findComponent({ name: "ResizeHandle" }).exists()).toBe(false);
      await w.get("[data-testid=row-b]").trigger("click");
      const slip = w.get("[data-slip] [data-testid=card]");
      expect(slip.attributes("data-shown")).toBe("b");
      expect(w.get("main").element.contains(slip.element)).toBe(false);
      const asides = w.findAll("aside[aria-label=Detail]");
      expect(asides).toHaveLength(1);
      expect(asides[0].attributes("data-slip")).toBeDefined();
    });

    it("does not open for the turn changing, and a slip is always closable", async () => {
      const { store, w } = mountHost();
      await ready(w);
      store.nextTurn();
      await ready(w);
      expect(card(w).exists()).toBe(false);
      await w.get("[data-testid=row-a]").trigger("click");
      store.nextTurn();
      await ready(w);
      await w.get("[data-testid=row-b]").trigger("click");
      expect(card(w).attributes("data-closable")).toBe("true");
      await w.get("[data-testid=close]").trigger("click");
      expect(card(w).exists()).toBe(false);
    });
  });

  describe("below md: one pane, the card a full sheet, the turn controls in the foot", () => {
    beforeEach(() => {
      width.phone.value = true;
      width.wide.value = false;
    });

    // Bug caught: the phone keeping a 16rem column, or both panes drawn at once.
    it("shows the roster alone, with a List | Map switch because there is a map, and no left column", async () => {
      const { w } = mountHost();
      await ready(w);
      expect(w.find("aside[aria-label=Initiative]").exists()).toBe(false);
      expect(w.findAll("button").map((b) => b.text())).toEqual(expect.arrayContaining(["List", "Map"]));
      expect(w.find("[data-testid=play-centre-roster]").exists()).toBe(true);
      expect(map(w).exists()).toBe(false);
      await w.findAll("button").find((b) => b.text() === "Map")!.trigger("click");
      await ready(w);
      expect(map(w).exists()).toBe(true);
      expect(w.find("[data-testid=play-centre-roster]").exists()).toBe(false);
    });

    // Bug caught: a tap opening the half-height sheet inside the frame, or a close leaving the pick on.
    it("a tap opens the card in the body, and closing it un-picks", async () => {
      const { w } = mountHost();
      await ready(w);
      expect(bodyCard()).toBeNull();
      await w.get("[data-testid=row-c]").trigger("click");
      expect(bodyCard()?.getAttribute("data-shown")).toBe("c");
      (document.body.querySelector("[data-testid=close]") as HTMLElement).click();
      await ready(w);
      expect(bodyCard()).toBeNull();
      expect((w.vm as unknown as { follow: { selectedId: { value: string | null } } }).follow.selectedId.value).toBeNull();
    });

    it("the turn bar is in the foot and its centre opens whose turn it is", async () => {
      const { w } = mountHost();
      await ready(w);
      await w.get("[data-testid=turn-bar]").trigger("click");
      expect(bodyCard()?.getAttribute("data-shown")).toBe("a");
    });

    it("a turn change opens nothing", async () => {
      const { store, w } = mountHost();
      await ready(w);
      store.nextTurn();
      await ready(w);
      expect(bodyCard()).toBeNull();
    });
  });

  describe("the bar and the Tools sheet", () => {
    // Bug caught: Tools only ever opening, so the sheet could be closed only from inside it.
    it("pressing Tools twice closes the sheet", async () => {
      const { w } = mountHost();
      await ready(w);
      const open = () => w.get("[data-testid=sheet]").attributes("data-open");
      await w.get("[data-testid=tools]").trigger("click");
      expect(open()).toBe("true");
      await w.get("[data-testid=tools]").trigger("click");
      expect(open()).toBe("false");
    });
  });

  // Bug caught: the sound deck's handle missing during a fight, or left over after it.
  it("shows the sound deck as a closed drawer while it is on screen and clears it when it goes", async () => {
    const ui = useSoundboardUiStore();
    const { w } = mountHost();
    await ready(w);
    expect(ui.deckDuringFight).toBe("closed");
    w.unmount();
    expect(ui.deckDuringFight).toBeNull();
  });
});
