// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { effectScope, nextTick, ref, shallowRef } from "vue";
import { occluders, type Occluders } from "@/lib/battlemap/occlusion";
import { useCampaignStore } from "@/stores/campaign";
import type { Campaign } from "@/types/campaign.types";
import type { RunCombatant } from "@/types/encounter.types";

const h = vi.hoisted(() => ({
  occluders: null as null | { value: Occluders | null },
  moveToken: vi.fn(),
  saveMapVoid: vi.fn(),
  combatants: [] as RunCombatant[],
}));

vi.mock("@/composables/encounters/useEncounterRoom", () => ({
  useEncounterRoom: () => ({
    surface: ref({ imageUrl: "map.png", focusCells: [], mapLocation: { id: "l1" }, calibration: { cells_per_image_width: 4 } }),
    zoneGround: ref({ difficult: new Set(), impassable: new Set(["0,1"]) }),
    settled: ref(true),
  }),
}));
vi.mock("@/composables/encounters/useEncounterLive", () => ({
  liveState: { value: null },
  useEncounterLive: () => ({ moveToken: h.moveToken }),
}));
vi.mock("@/composables/encounters/useMapCanvas", () => ({
  useMapCanvas: () => ({
    canvasHost: ref(null), imageNaturalW: ref(400), imageNaturalH: ref(200), imageReady: ref(true),
    panX: ref(0), panY: ref(0), scale: ref(1), hostW: ref(400), hostH: ref(200),
  }),
}));
vi.mock("@/composables/encounters/useFightMapSight", () => ({
  useFightMapSight: () => ({
    memory: { memory: ref(new Set()) },
    doorStates: ref([]),
    grid: ref({ cols: 4, rows: 2 }),
    viewers: ref([]),
    sight: ref(new Set()),
    occluders: h.occluders,
  }),
}));
vi.mock("@/lib/battlemap/pictureFloor", () => ({ readPictureFloor: async () => new Set(["0,0"]), voidAround: () => new Set(["1,0"]) }));
vi.mock("@/composables/locations/mapVoid", () => ({ saveMapVoid: h.saveMapVoid }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: vi.fn() }) }));
vi.mock("@/stores/encounterRun", () => ({
  useEncounterRunStore: () => ({ combatants: h.combatants, availableMonsters: [], factions: [], ruleset: "2014", started: false }),
}));

import { useSoloFightMap } from "./useSoloFightMap";

const me = { instance_id: "me", type: "party", name: "me", faction_id: "f", hp: 10, max_hp: 10, position: { x: 0, y: 0 } } as unknown as RunCombatant;

// A fence down the whole of a 4x2 map between columns 0 and 1, and nothing else drawn.
async function fencedMap() {
  h.occluders = shallowRef(occluders({ walls: [], doors: [], solid: [], barriers: [{ id: "f", a: [1, 0], b: [1, 2] }] }));
  h.combatants = [me];
  useCampaignStore().activeCampaign = { id: "c1" } as Campaign;
  const beforeLeaving = vi.fn(async () => true);
  const map = effectScope().run(() =>
    useSoloFightMap({
      encounterId: "e1", playedInstanceId: "me", canMove: true, speedFeet: 30, movedFeet: 0, dashFeet: 30,
      arming: false, onMoved: vi.fn(), beforeLeaving, onTarget: vi.fn(),
    }),
  )!;
  await new Promise((done) => setTimeout(done));
  await nextTick();
  return { map, beforeLeaving };
}

describe("the solo player's map and a fence (#1465)", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
  });

  // Bug: reach handed the sight segments, so the player's token walks through the fence.
  it("refuses a walk across it", async () => {
    const { map, beforeLeaving } = await fencedMap();
    map.onTokenMoved("me", { x: 2, y: 0 });
    expect(map.refusal.value).toBe("You cannot get there this turn.");
    expect(beforeLeaving).not.toHaveBeenCalled();
  });

  // #1482 bug: ground the DM marked Impassable walked at double cost.
  it("refuses a step onto impassable ground", async () => {
    const { map, beforeLeaving } = await fencedMap();
    map.onTokenMoved("me", { x: 0, y: 1 });
    expect(map.refusal.value).toBe("You cannot get there this turn.");
    expect(beforeLeaving).not.toHaveBeenCalled();
  });

  // Bug: a fenced plan counted as nothing drawn, so a guess from the picture is stored over it for the server's moves.
  it("is a drawn map, so no void is guessed from the picture", async () => {
    await fencedMap();
    expect(h.saveMapVoid).not.toHaveBeenCalled();
  });
});
