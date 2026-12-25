// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { toValue, type MaybeRefOrGetter } from "vue";
import { useCampaignStore } from "@/stores/campaign";
import type { Campaign } from "@/types/campaign.types";
import { mount } from "@vue/test-utils";
import { defineComponent, effectScope } from "vue";
import { useHotkeys } from "@/composables/useHotkeys";
import { exploreToken } from "@/lib/locations/explore";
import type { BattleSurface } from "@/lib/battlemap/roomBridge";
import type { RunCombatant } from "@/types/encounter.types";

const h = await vi.hoisted(async () => {
  const { ref } = await import("vue");
  return {
    canvasHost: ref(null),
    hostW: ref(800),
    hostH: ref(600),
    imageNaturalW: ref(300),
    imageNaturalH: ref(300),
    imageReady: ref(true),
    panX: ref(0),
    panY: ref(0),
    scale: ref(1),
  };
});
vi.mock("@/composables/encounters/useMapCanvas", () => ({
  useMapCanvas: () => ({
    ...h,
    onImageLoad: vi.fn(),
    onWheel: vi.fn(),
    startPan: vi.fn(),
    continuePan: vi.fn(),
    endPan: vi.fn(),
    resetView: vi.fn(),
  }),
}));

const table = vi.hoisted(() => ({ sendPing: vi.fn(), startMeasure: vi.fn(), endMeasure: vi.fn(), campaignId: null as unknown }));
vi.mock("@/composables/table/useTableChannel", async () => {
  const { ref } = await import("vue");
  return {
    useTableChannel: (campaignId: unknown) => (table.campaignId = campaignId, {
      pings: ref([]), measures: ref([]), drawings: ref([]), connected: ref(false), sendPing: table.sendPing, startMeasure: table.startMeasure,
      updateMeasure: vi.fn(), endMeasure: table.endMeasure, draw: vi.fn(), clearDrawing: vi.fn(), clearAll: vi.fn(), clearUnpinned: vi.fn(),
    }),
  };
});
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ user: { id: "dm-1" }, publicName: "Mira" }) }));

import ExploreMap from "./ExploreMap.vue";

// What the token layer is handed, so a test can drag a token the way a pointer would.
let dragToken: (id: string, to: { x: number; y: number }) => void = () => {};
const TokenLayerStub = defineComponent({
  name: "BattleMapTokenLayer",
  props: ["onPositionChange", "onSelect", "onDragPreview", "combatants", "selectedInstanceIds"],
  setup(props) {
    dragToken = (id, to) => props.onPositionChange(id, to);
    return () => null;
  },
});

const surface = {
  calibration: { cells_per_image_width: 30, origin_x_pct: 0, origin_y_pct: 0 },
  imageUrl: "x",
  live: null,
} as Partial<BattleSurface> as BattleSurface;

function hero(id: string, x: number, y: number): RunCombatant {
  return exploreToken({ id, name: id, current_hp: 5, max_hp: 5, portrait_url: null, portrait_focal_point: null }, { x, y });
}

function unplaced(id: string): RunCombatant {
  return exploreToken({ id, name: id, current_hp: 5, max_hp: 5, portrait_url: null, portrait_focal_point: null }, null);
}

function mountMap(groupIds: string[], selectedId: string, tokens: RunCombatant[] = [hero("a", 2, 2), hero("b", 3, 2), hero("c", 2, 3)]) {
  return mount(ExploreMap, {
    props: {
      surface,
      tokens,
      rooms: [],
      enteringCells: [],
      impassable: new Set<string>(),
      selectedId,
      groupIds,
    },
    global: { stubs: { BattleMapStack: true, PlayMovePath: true, ExploreRoomLayer: true, BattleMapTokenLayer: TokenLayerStub } },
  });
}

beforeEach(() => {
  setActivePinia(createPinia());
  vi.clearAllMocks();
});

describe("ExploreMap", () => {
  // Bug caught (#1327): the AI table's map opened the campaign's live table channel, so a solo player's measure lines
  // went out over Broadcast to a campaign that was not at a table.
  it("keeps an AI-table player's marks off the live table, and opens it for the Map Table", () => {
    useCampaignStore().activeCampaign = { id: "camp-1" } as Campaign;
    mount(ExploreMap, {
      props: { surface, tokens: [], rooms: [], enteringCells: [], impassable: new Set<string>(), asPlayer: true },
      global: { stubs: { BattleMapStack: true, PlayMovePath: true, ExploreRoomLayer: true, BattleMapTokenLayer: TokenLayerStub } },
    });
    expect(toValue(table.campaignId as MaybeRefOrGetter<string | null>)).toBeNull();
    mountMap([], "p-a");
    expect(toValue(table.campaignId as MaybeRefOrGetter<string | null>)).toBe("camp-1");
  });

  // #1125 decision 9: "they move together and keep their order".
  it("moves everyone selected by the lead's own offset, so the formation keeps its shape", () => {
    const w = mountMap(["p-a", "p-b", "p-c"], "p-a");
    dragToken("p-a", { x: 7, y: 5 });
    const moves = w.emitted("move") as Record<string, { x: number; y: number }>[][];
    const merged = Object.assign({}, ...moves.map((m) => m[0]));
    expect(merged).toEqual({ a: { x: 7, y: 5 }, b: { x: 8, y: 5 }, c: { x: 7, y: 6 } });
  });

  it("sends one token alone when it is the only one selected", () => {
    const w = mountMap([], "p-b");
    dragToken("p-b", { x: 9, y: 9 });
    const moves = w.emitted("move") as Record<string, { x: number; y: number }>[][];
    expect(Object.assign({}, ...moves.map((m) => m[0]))).toEqual({ b: { x: 9, y: 9 } });
  });

  // #1125 frame 11: fog is by room when exploring, so the belt is the walking subset.
  it("offers Move, Measure, Ping and Draw, and no Area, Fog or Darkness", () => {
    const w = mountMap([], "p-a");
    const bar = w.find("[role=toolbar]");
    expect(["Move", "Measure", "Ping", "Draw"].every((t) => bar.find(`[aria-label='${t}']`).exists())).toBe(true);
    expect(["Area", "Fog", "Darkness"].some((t) => bar.find(`[aria-label='${t}']`).exists())).toBe(false);
  });

  it("Ping sends the pressed point to the table instead of moving the party", async () => {
    const w = mountMap([], "p-a");
    await w.find("[aria-label='Ping']").trigger("click");
    const host = w.find("[data-testid=explore-map-host]");
    (host.element as HTMLElement).setPointerCapture = vi.fn();
    // 800px across 30 cells at scale 1 of a 300px image: 10px a cell.
    const e = new MouseEvent("pointerdown", { clientX: 35, clientY: 21, bubbles: true });
    Object.defineProperty(e, "pointerId", { value: 1 });
    host.element.dispatchEvent(e);
    expect(table.sendPing).toHaveBeenCalledWith(3.5, 2.1);
    expect(w.emitted("move")).toBeUndefined();
  });

  // #1208: the map's Escape was always bound, so it took every press and the page's and the scratchpad's never ran.
  describe("Escape", () => {
    function beneath() {
      const handler = vi.fn();
      const scope = effectScope();
      scope.run(() => useHotkeys([{ combo: "escape", description: "Beneath", dismiss: true, handler }]));
      return { handler, stop: () => scope.stop() };
    }
    const escape = () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

    it("is left for whoever is beneath while no line is held", () => {
      const under = beneath();
      const w = mountMap([], "p-a");
      escape();
      expect(under.handler).toHaveBeenCalledTimes(1);
      w.unmount();
      under.stop();
    });

    it("lets go of a held line first, and only the next press goes beneath", async () => {
      const under = beneath();
      const w = mountMap([], "p-a");
      await w.find("[aria-label='Measure']").trigger("click");
      const host = w.find("[data-testid=explore-map-host]");
      (host.element as HTMLElement).setPointerCapture = vi.fn();
      const e = new MouseEvent("pointerdown", { clientX: 35, clientY: 21, bubbles: true });
      Object.defineProperty(e, "pointerId", { value: 1 });
      host.element.dispatchEvent(e);
      await w.vm.$nextTick();

      escape();
      expect(table.endMeasure).toHaveBeenCalledTimes(1);
      expect(under.handler).not.toHaveBeenCalled();

      await w.vm.$nextTick();
      escape();
      expect(under.handler).toHaveBeenCalledTimes(1);
      w.unmount();
      under.stop();
    });
  });

  // #1134: "a door can be opened while exploring and stays open into a fight".
  describe("doors", () => {
    const doorSurface = {
      ...surface,
      live: { walls: [], solid: [], lights: [], darkness: "dark", doors: [{ id: "3,2:N", a: [3, 2], b: [4, 2], open: false, leaf: null }] },
    } as unknown as BattleSurface;

    async function press(w: ReturnType<typeof mountMap>, x: number, y: number) {
      const host = w.find("[data-testid=explore-map-host]");
      (host.element as HTMLElement).setPointerCapture = vi.fn();
      // 10px a cell, as in the Ping test.
      const e = new MouseEvent("pointerdown", { clientX: x, clientY: y, bubbles: true });
      Object.defineProperty(e, "pointerId", { value: 1 });
      host.element.dispatchEvent(e);
    }

    it("asks to open the shut door under a press, under any tool, and starts no pan or ping", async () => {
      const w = mountMap([], "p-a");
      await w.setProps({ surface: doorSurface });
      await w.find("[aria-label='Ping']").trigger("click");
      await press(w, 35, 21);
      expect(w.emitted("door")).toEqual([["3,2:N", true]]);
      expect(table.sendPing).not.toHaveBeenCalled();
    });

    it("asks to shut a door the map holds open, from the drawn state plus the doors it holds", async () => {
      const w = mountMap([], "p-a");
      await w.setProps({ surface: doorSurface, doorStates: [{ id: "3,2:N", open: true }] });
      await press(w, 35, 21);
      expect(w.emitted("door")).toEqual([["3,2:N", false]]);
    });

    it("leaves a press away from any door alone", async () => {
      const w = mountMap([], "p-a");
      await w.setProps({ surface: doorSurface });
      await press(w, 200, 200);
      expect(w.emitted("door")).toBeUndefined();
    });

    it("draws the picture with the doors the map holds", async () => {
      const w = mountMap([], "p-a");
      await w.setProps({ surface: doorSurface, doorStates: [{ id: "3,2:N", open: true }] });
      expect(w.findComponent({ name: "BattleMapStack" }).props("doorStates")).toEqual([{ id: "3,2:N", open: true }]);
    });
  });

  // #1465 bug: a player's own token walking through a fence, because reach was handed the sight segments.
  it("refuses a player a walk across a fence", () => {
    const fence = Array.from({ length: 30 }, (_, y) => ({ id: `3,${y}:W`, a: [3, y], b: [3, y + 1] }));
    const live = { walls: [], barriers: fence, doors: [], solid: [], lights: [], darkness: "daylight" };
    const w = mount(ExploreMap, {
      props: { surface: { ...surface, live } as unknown as BattleSurface, tokens: [hero("a", 2, 2)], rooms: [], enteringCells: [], impassable: new Set<string>(), asPlayer: true },
      global: { stubs: { BattleMapStack: true, PlayMovePath: true, ExploreRoomLayer: true, BattleMapTokenLayer: TokenLayerStub } },
    });
    dragToken("p-a", { x: 5, y: 2 });
    expect(w.emitted("move")).toBeUndefined();
    dragToken("p-a", { x: 1, y: 2 });
    expect(w.emitted("move")).toEqual([[{ a: { x: 1, y: 2 } }]]);
  });

  // #1482: impassable ground stops a player's own walk; the Dungeon Master is never refused.
  it.each([[true, undefined], [false, [[{ a: { x: 3, y: 2 } }]]]])("a walk onto impassable ground, as player %s", (asPlayer, moved) => {
    const w = mount(ExploreMap, {
      props: { surface, tokens: [hero("a", 2, 2)], rooms: [], enteringCells: [], asPlayer, impassable: new Set(["3,2"]) },
      global: { stubs: { BattleMapStack: true, PlayMovePath: true, ExploreRoomLayer: true, BattleMapTokenLayer: TokenLayerStub } },
    });
    dragToken("p-a", { x: 3, y: 2 });
    expect(w.emitted("move")).toEqual(moved);
  });

  // The Hollow Clearing bug: unplaced tokens went to the token layer, which stacks them in a strip along row 0.
  it("never hands an unplaced character to the token layer", () => {
    const w = mountMap([], "p-a", [hero("a", 2, 2), unplaced("b")]);
    const shown = (w.findComponent({ name: "BattleMapTokenLayer" }).props("combatants") as RunCombatant[]).map((t) => t.instance_id);
    expect(shown).toEqual(["p-a"]);
  });

  function clickAt(w: ReturnType<typeof mountMap>, clientX: number, clientY: number) {
    const host = w.find("[data-testid=explore-map-host]");
    (host.element as HTMLElement).setPointerCapture = vi.fn();
    for (const type of ["pointerdown", "pointerup"]) {
      const e = new MouseEvent(type, { clientX, clientY, bubbles: true });
      Object.defineProperty(e, "pointerId", { value: 1 });
      host.element.dispatchEvent(e);
    }
  }

  it("seats the selected characters who have no square at the clicked square", () => {
    const w = mountMap(["p-a", "p-b"], "p-a", [unplaced("a"), unplaced("b")]);
    clickAt(w, 35, 21); // 10px a cell: square (3, 2)
    expect(w.emitted("seat")).toEqual([[["a", "b"], { x: 3, y: 2 }]]);
  });

  it("does not seat a character who is not selected", () => {
    const w = mountMap([], "p-a", [unplaced("a"), unplaced("b")]);
    clickAt(w, 35, 21);
    expect((w.emitted("seat") as [string[], unknown][])[0][0]).toEqual(["a"]);
  });

  it("tells the screen how many squares the picture holds", () => {
    const w = mountMap([], "p-a");
    // 30 cells across a 300 by 300 picture: 30 down.
    expect(w.emitted("frame")?.[0]).toEqual([{ across: 30, down: 30 }]);
  });
});
