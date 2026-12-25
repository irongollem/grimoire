// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import type { MapLiveDoor } from "@/types/mapLive.types";
import type { RunCombatant } from "@/types/encounter.types";

const h = vi.hoisted(() => ({
  liveState: { value: null as unknown },
  scheduleMapPush: vi.fn(),
  liveArgs: [] as unknown[],
  sightGrid: null as unknown,
  moveToken: vi.fn(() => Promise.resolve()),
  surface: { value: null as unknown },
  zoneGround: { value: { difficult: new Set<string>(), impassable: new Set<string>() } },
  regions: { value: [] as unknown[] },
  memory: { value: new Set<string>() },
  remember: vi.fn(() => Promise.resolve()),
  hide: vi.fn(() => Promise.resolve()),
  forgetAll: vi.fn(() => Promise.resolve()),
  replaceWith: vi.fn(() => Promise.resolve()),
  explored: new Set<string>(),
  assert: vi.fn(),
  statesLoaded: { value: true },
  doors: { value: [] as { id: string; open: boolean }[] },
  setDoor: vi.fn(() => Promise.resolve()),
  doorArgs: [] as unknown[],
  heal: vi.fn(),
  isDM: { value: true },
}));

vi.mock("@/composables/locations/useHealPictureShape", () => ({ useHealPictureShape: h.heal }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ get isDM() { return h.isDM.value; } }) }));

vi.mock("@/composables/locations/useMapDoors", () => ({
  useMapDoors: (...args: unknown[]) => {
    h.doorArgs = args;
    return { doorStates: h.doors, setDoor: h.setDoor };
  },
}));

vi.mock("@/composables/locations/useMapMemory", () => ({
  useMapMemory: () => ({
    memory: h.memory, isLoading: { value: false }, remember: h.remember, hide: h.hide, forgetAll: h.forgetAll, replaceWith: h.replaceWith,
  }),
}));
vi.mock("@/composables/encounters/usePartySight", async () => {
  const { ref: r } = await import("vue");
  return {
    usePartySight: (opts: { grid: unknown }) => {
      h.sightGrid = opts.grid;
      return { viewers: r([]), sight: r(new Set<string>()) };
    },
  };
});
vi.mock("@/composables/locations/useRememberSight", () => ({ useRememberSight: vi.fn() }));
vi.mock("@/composables/locations/useLocationState", () => ({
  useLocationStateForRooms: () => ({
    isSuccess: h.statesLoaded,
    stateOf: (id: string) => (h.explored.has(id) ? { value: true } : undefined),
  }),
  useAssertLocationState: () => ({ mutate: h.assert }),
}));

vi.mock("@/composables/encounters/useEncounterRoom", () => ({
  useEncounterRoom: () => ({
    encounter: ref({ id: "e1", location_id: "l1", factions: [] }),
    location: ref({ id: "l1", location_type: "region" }),
    mapLocation: ref({ id: "l1" }),
    surface: h.surface,
    focusRoom: ref(null),
    terrainZones: ref([]),
    zoneGround: h.zoneGround,
    regions: h.regions,
  }),
}));
vi.mock("@/composables/encounters/useEncounterLive", () => ({
  useEncounterLive: (...args: unknown[]) => {
    h.liveArgs = args;
    return {
    liveStateLoaded: ref(true),
    scheduleMapPush: h.scheduleMapPush,
    moveToken: h.moveToken,
    };
  },
  liveState: h.liveState,
}));
vi.mock("@/composables/monsters/useMonstersByIds", () => ({ useMonstersByIds: () => ({ data: ref(new Map()) }) }));
vi.mock("@/composables/locations/useLocations", () => ({
  useLocationNames: () => ref(new Map([["r1", "Crypt"], ["r2", "Hall"]])),
}));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: vi.fn() }) }));

import { usePlayMapState } from "./usePlayMapState";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { useCampaignStore } from "@/stores/campaign";
import type { Campaign, ExploreParty } from "@/types/campaign.types";

function combatant(id: string, position?: { x: number; y: number }): RunCombatant {
  return {
    instance_id: id, type: "monster", name: id, faction_id: "f", initiative: 10, hp: 10, max_hp: 10, ac: "12",
    conditions: [], curses: [], death_saves: { successes: 0, failures: 0 }, dex_mod: 0, position,
  };
}

const door: MapLiveDoor = { id: "3,2:N", a: [3, 2], b: [4, 2], open: false, leaf: null };

function setup(mode: "dm" | "follower" = "dm", imageSize: { w: number; h: number } | null = null) {
  return usePlayMapState(ref("e1"), mode, imageSize);
}

describe("usePlayMapState", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    h.liveState.value = null;
    h.zoneGround.value = { difficult: new Set(), impassable: new Set() };
    h.regions.value = [];
    h.memory.value = new Set();
    h.doors.value = [];
    h.explored = new Set();
    h.statesLoaded.value = true;
    useCampaignStore().activeCampaign = { id: "c1", explore_party: null } as Campaign;
    h.surface.value = {
      focusRoomId: null, focusCells: [], mapLocation: { id: "l1", is_battle_map: false },
      calibration: { cells_per_image_width: 10, origin_x_pct: 0, origin_y_pct: 0 },
      live: { doors: [door] },
    };
  });

  // Recording the picture's shape writes the location row: a follower window and a player's account must never do it.
  it("records the map's shape only from the DM's own window", () => {
    const enabled = (mode: "dm" | "follower", isDM: boolean) => {
      h.heal.mockClear();
      h.isDM.value = isDM;
      setup(mode);
      return (h.heal.mock.calls[0]![0] as { enabled: () => boolean }).enabled();
    };
    expect(enabled("dm", true)).toBe(true);
    expect(enabled("follower", true)).toBe(false);
    expect(enabled("dm", false)).toBe(false);
    h.isDM.value = true;
  });

  // The same component is reused from /encounters/A/run to /encounters/B/run: live state bound to A's id would push B's
  // doors and tokens into A's fight.
  it("binds the live state to the encounter id as it changes, not to the id at setup", () => {
    const id = ref("e1");
    usePlayMapState(id, "dm");
    const bound = h.liveArgs[0] as { value?: string } | (() => string);
    const read = () => (typeof bound === "function" ? bound() : bound.value);
    expect(read()).toBe("e1");
    id.value = "e2";
    expect(read()).toBe("e2");
  });

  // A box calibration of 29.9999 made the column count fractional, so sight indexed row 0 only and the fog never lifted.
  it("hands sight a whole number of columns for a fractional calibration", () => {
    h.surface.value = { ...(h.surface.value as object), calibration: { cells_per_image_width: 29.9999, origin_x_pct: 0, origin_y_pct: 0 } };
    usePlayMapState(ref("e1"), "dm", { w: 1000, h: 1000 });
    expect((h.sightGrid as { value: unknown }).value).toEqual({ cols: 30, rows: 30 });
  });

  // #1465 bug: a dragged token's path reading the sight segments, so it goes through fences.
  it("hands a move the fences as well as the walls", () => {
    const fence = { id: "f", a: [1, 0], b: [1, 1] };
    h.surface.value = { ...(h.surface.value as object), live: { version: 3, walls: [], barriers: [fence], doors: [], solid: [] } };
    expect(setup().moveTerrain.value.walls).toEqual([fence]);
  });

  // #1125 frame 10: "doors toggle by clicking a door in ANY tool", so the click must find the door and nothing else.
  it("opens the door under the click through the map's doors, live or not, and leaves other clicks alone", () => {
    const s = setup();
    expect(s.toggleDoorAt(3.5, 2.1)).toBe(true);
    expect(h.setDoor).toHaveBeenCalledWith("3,2:N", true);
    expect(h.scheduleMapPush).not.toHaveBeenCalled();
    expect((h.doorArgs[1] as () => string)()).toBe("l1");

    h.setDoor.mockClear();
    expect(s.toggleDoorAt(8, 8)).toBe(false);
    expect(h.setDoor).not.toHaveBeenCalled();
  });

  it("shuts a door the map holds open, from the drawn state plus the overrides", () => {
    h.doors.value = [{ id: "3,2:N", open: true }];
    setup().toggleDoorAt(3.5, 2.1);
    expect(h.setDoor).toHaveBeenCalledWith("3,2:N", false);
  });

  it("a follower window never writes a door", () => {
    expect(setup("follower").toggleDoorAt(3.5, 2.1)).toBe(false);
    expect(h.setDoor).not.toHaveBeenCalled();
  });

  it("does not push anything before the fight is live", () => {
    const s = setup();
    s.toggleDoorAt(3.5, 2.1);
    s.toggleDarknessAt(2, 2, 15);
    expect(h.scheduleMapPush).not.toHaveBeenCalled();
  });

  it("a second click inside a darkness sphere removes it instead of stacking another", () => {
    const s = setup();
    s.toggleDarknessAt(5, 5, 15);
    expect(s.darknessZones.value).toHaveLength(1);
    s.toggleDarknessAt(5.2, 5.1, 15);
    expect(s.darknessZones.value).toHaveLength(0);
  });

  // Fog is the map's memory: a stroke writes through it, live or not, and never into the fight's row.
  it("the Reveal brush remembers only squares not yet remembered, and Hide forgets only remembered ones", () => {
    h.memory.value = new Set(["2,1"]);
    const s = setup();
    s.paintFog(new Set(["1,1", "2,1"]), "reveal");
    expect(h.remember).toHaveBeenCalledWith(["1,1"]);
    s.paintFog(new Set(["2,1", "9,9"]), "hide");
    expect(h.hide).toHaveBeenCalledWith(["2,1"]);
    expect(h.scheduleMapPush).not.toHaveBeenCalled();
  });

  it("Reveal all replaces the memory with the picture's cells, and Hide all forgets it", () => {
    const s = setup();
    s.revealAll(100, 50);
    const cells = (h.replaceWith.mock.calls[0] as unknown as [Set<string>])[0];
    expect(cells.size).toBe(50);
    expect(cells.has("9,4")).toBe(true);
    s.hideAll();
    expect(h.forgetAll).toHaveBeenCalledTimes(1);
  });

  // A follower window shows the table, it does not edit it.
  it("a follower window never writes the map's memory", () => {
    const s = setup("follower");
    s.paintFog(new Set(["1,1"]), "reveal");
    s.paintFog(new Set(["1,1"]), "hide");
    s.revealAll(100, 50);
    s.hideAll();
    expect(h.remember).not.toHaveBeenCalled();
    expect(h.hide).not.toHaveBeenCalled();
    expect(h.replaceWith).not.toHaveBeenCalled();
    expect(h.forgetAll).not.toHaveBeenCalled();
  });

  // Seeding the focus room's cells open used to put a fight's start into the map's memory.
  it("starting a fight in a room reveals nothing: the focus room is not seeded into the memory", () => {
    h.liveState.value = { encounter_id: "e1", combatants_live: [combatant("a")], current_round: 0, active_combatant_index: 0 };
    h.surface.value = { ...(h.surface.value as object), focusRoomId: "r1", focusCells: ["0,0", "1,0"] };
    setup();
    expect(h.remember).not.toHaveBeenCalled();
    expect(h.replaceWith).not.toHaveBeenCalled();
  });

  describe("entering a room marks it Explored", () => {
    function pc(id: string, at: { x: number; y: number }): RunCombatant {
      return { ...combatant(id, at), type: "player" };
    }
    function region(room: string, cells: [number, number][]) {
      return { region_role: "space", space_location_id: room, cells: cells.map(([x, y]) => `${x},${y}`) };
    }
    function inRooms(tokens: RunCombatant[]) {
      h.regions.value = [region("room-a", [[0, 0], [1, 0]]), region("room-b", [[5, 5]])];
      h.liveState.value = { encounter_id: "e1", combatants_live: tokens, current_round: 1, active_combatant_index: 0 };
      return setup();
    }

    it("asserts explored once for a room a character stands in, with the fight as its note", () => {
      const s = inRooms([pc("p1", { x: 0, y: 0 }), pc("p2", { x: 1, y: 0 })]);
      expect(h.assert).toHaveBeenCalledTimes(1);
      expect(h.assert).toHaveBeenCalledWith({ location_id: "room-a", fact: "explored", value: true, note: "entered in a fight" });
      s.moveCombatant("p1", { x: 0, y: 0 });
    });

    it("leaves a room already explored, and a monster's room, alone", () => {
      h.explored = new Set(["room-a"]);
      inRooms([pc("p1", { x: 0, y: 0 }), { ...combatant("m1", { x: 5, y: 5 }), type: "monster" }]);
      expect(h.assert).not.toHaveBeenCalled();
    });

    it("waits until the explored facts have loaded rather than re-asserting what it cannot see", () => {
      h.statesLoaded.value = false;
      inRooms([pc("p1", { x: 0, y: 0 })]);
      expect(h.assert).not.toHaveBeenCalled();
    });

    it("a follower window asserts nothing", () => {
      h.regions.value = [region("room-a", [[0, 0]])];
      h.liveState.value = { encounter_id: "e1", combatants_live: [pc("p1", { x: 0, y: 0 })], current_round: 1, active_combatant_index: 0 };
      setup("follower");
      expect(h.assert).not.toHaveBeenCalled();
    });
  });

  // The tray lists exactly who the map has no square for.
  it("lists only the combatants with no position as unplaced, and draws only the placed", () => {
    const store = useEncounterRunStore();
    store.combatants = [combatant("a", { x: 1, y: 1 }), combatant("b"), combatant("c", { x: 0, y: 0 })];
    const s = setup();
    expect(s.unplaced.value.map((c) => c.instance_id)).toEqual(["b"]);
    expect(s.placed.value.map((c) => c.instance_id)).toEqual(["a", "c"]);
  });

  // Live, positions live on the row; the runner's store does not hear players' moves.
  it("reads positions from the saved row, not from the runner's store", () => {
    const store = useEncounterRunStore();
    store.combatants = [combatant("a")];
    h.liveState.value = { encounter_id: "e1", combatants_live: [combatant("a", { x: 4, y: 4 })], current_round: 1, active_combatant_index: 0 };
    expect(setup().unplaced.value).toEqual([]);
  });

  it("fails if the map draws the runner's store instead of the saved row before the first round", () => {
    useEncounterRunStore().combatants = [combatant("a")];
    h.liveState.value = { encounter_id: "e1", combatants_live: [combatant("a", { x: 4, y: 4 })], current_round: 0, active_combatant_index: 0 };
    expect(setup().unplaced.value).toEqual([]);
  });

  // Every run is a saved row (#1201): a position is not a command, so it goes through the row before the fight is live too,
  // where a store-only move would be thrown away the next time the server's answer is shown.
  it("fails if a token moved before the first round stays in the runner's store, where the next answer would undo it", () => {
    const store = useEncounterRunStore();
    store.combatants = [combatant("a")];
    h.liveState.value = { encounter_id: "e1", combatants_live: [combatant("a")], current_round: 0, active_combatant_index: 0 };
    const s = setup();
    s.moveCombatant("a", { x: 2, y: 3 });
    expect(h.moveToken).toHaveBeenCalledWith("a", { x: 2, y: 3 });
    expect(store.combatants[0].position).toBeUndefined();

    s.moveCombatant("a", { x: 5, y: 5 });
    expect(h.moveToken).toHaveBeenCalledWith("a", { x: 5, y: 5 });
  });

  // #1120: the second window never builds the runner's store, so before going live it has no fight to draw.
  it("a follower window draws nothing from the runner's store", () => {
    const store = useEncounterRunStore();
    store.combatants = [combatant("a", { x: 1, y: 1 })];
    expect(setup("follower").placed.value).toEqual([]);
    expect(setup("dm").placed.value).toHaveLength(1);
  });

  // #1125 decision 11: the move counter prices difficult ground and squeezes from what the map itself draws.
  it("reads a move against the zones on the map and the walls and closed doors a big token can wedge in", () => {
    h.zoneGround.value = { difficult: new Set(["2,2", "3,2"]), impassable: new Set(["5,5"]) };
    h.surface.value = {
      ...(h.surface.value as object),
      live: { walls: [{ id: "w", a: [1, 1], b: [1, 3] }], doors: [door], solid: [] },
    };
    const terrain = setup().moveTerrain.value;
    expect([...terrain.difficult].sort()).toEqual(["2,2", "3,2"]);
    expect([...(terrain.impassable ?? [])]).toEqual(["5,5"]);
    expect(terrain.walls.map((w) => w.id).sort()).toEqual(["3,2:N", "w"]);
  });

  it("an open door no longer wedges anyone", () => {
    h.surface.value = { ...(h.surface.value as object), live: { walls: [], doors: [door], solid: [] } };
    h.doors.value = [{ id: "3,2:N", open: true }];
    expect(setup().moveTerrain.value.walls).toEqual([]);
  });
  // #1125 decision 9: a fight started while exploring the site stands everyone where they were.
  // #1437: a test run is never shared, and its tokens are seated like any other fight's.
  it.each([
    ["seats a fight that has begun though no player sees it", 1, null, 1],
    ["seats nobody before the first round", 0, null, 0],
    ["seats nobody in a fight that has ended", 3, "2026-12-13T20:00:00Z", 0],
  ])("%s", (_name, round, ended, moves) => {
    h.liveState.value = { encounter_id: "e1", is_running: false, ended_at: ended, combatants_live: [{ ...combatant("a"), type: "player" }], current_round: round, active_combatant_index: 0 };
    h.surface.value = { ...(h.surface.value as object), focusRoomId: "r1", focusCells: ["0,0"] };
    h.moveToken.mockClear();
    setup();
    expect(h.moveToken).toHaveBeenCalledTimes(moves);
  });

  describe("a fight started from exploring", () => {
    function hero(memberId: string): RunCombatant {
      return { ...combatant(`p-${memberId}`), type: "player", party_member_id: memberId };
    }
    function fightFrom(explore: ExploreParty | null) {
      useCampaignStore().activeCampaign = { id: "c1", explore_party: explore } as Campaign;
      h.liveState.value = { encounter_id: "e1", combatants_live: [hero("pm1"), hero("pm2")], current_round: 1, active_combatant_index: 0 };
      h.surface.value = {
        ...(h.surface.value as object),
        focusRoomId: "r1", focusCells: ["0,0", "1,0", "2,0"],
      };
      setup();
    }

    it("seats a character on the square they stood on, and seats the rest by the room", () => {
      fightFrom({ site_id: "l1", positions: { pm1: { x: 6, y: 4 } } });
      expect(h.moveToken).toHaveBeenCalledWith("p-pm1", { x: 6, y: 4 });
      expect(h.moveToken).toHaveBeenCalledWith("p-pm2", { x: 0, y: 0 });
    });

    it("ignores squares walked on another site", () => {
      fightFrom({ site_id: "another-site", positions: { pm1: { x: 6, y: 4 } } });
      expect(h.moveToken).toHaveBeenCalledWith("p-pm1", { x: 0, y: 0 });
    });

    it("does not seat a character past the right edge of the picture", () => {
      fightFrom({ site_id: "l1", positions: { pm1: { x: 10, y: 4 } } });
      expect(h.moveToken).not.toHaveBeenCalledWith("p-pm1", { x: 10, y: 4 });
    });
  });

  // Epic #1125 decision 11: unplaced foes wait in a tray, and "Scatter in a room" places them.
  describe("scatter in a room", () => {
    function region(room: string, cells: string[]) {
      return { region_role: "space", space_location_id: room, cells };
    }
    function liveWith(tokens: RunCombatant[], mode: "dm" | "follower" = "dm") {
      h.regions.value = [region("r1", ["0,0", "1,0"]), region("r2", ["5,5", "6,5", "5,6", "6,6"])];
      h.liveState.value = { encounter_id: "e1", combatants_live: tokens, current_round: 1, active_combatant_index: 0 };
      return setup(mode);
    }

    it("lists the rooms the map has cells for, named, with the room the fight is anchored in first", () => {
      h.surface.value = { ...(h.surface.value as object), focusRoomId: "r2" };
      const s = liveWith([combatant("orc")]);
      expect(s.rooms.value).toEqual([{ id: "r2", name: "Hall" }, { id: "r1", name: "Crypt" }]);
    });

    it("seats the foes with no square inside the chosen room and never the party", () => {
      const s = liveWith([combatant("orc"), { ...combatant("pc"), type: "player" }]);
      h.moveToken.mockClear();
      s.scatterInRoom("r2");
      expect(h.moveToken).toHaveBeenCalledTimes(1);
      const [id, at] = h.moveToken.mock.calls[0] as unknown as [string, { x: number; y: number }];
      expect(id).toBe("orc");
      expect(at.x).toBeGreaterThanOrEqual(5);
      expect(at.y).toBeGreaterThanOrEqual(5);
    });

    it("stands nobody on impassable ground (#1482)", () => {
      h.zoneGround.value = { difficult: new Set(), impassable: new Set(["5,5", "6,5", "5,6"]) };
      const s = liveWith([combatant("orc")]);
      h.moveToken.mockClear();
      s.scatterInRoom("r2");
      expect(h.moveToken.mock.calls).toEqual([["orc", { x: 6, y: 6 }]]);
    });

    it("does nothing in a follower window, which only reads the fight", () => {
      const s = liveWith([combatant("orc")], "follower");
      h.moveToken.mockClear();
      s.scatterInRoom("r2");
      expect(h.moveToken).not.toHaveBeenCalled();
    });

    it("does nothing for a room the map has no cells for", () => {
      const s = liveWith([combatant("orc")]);
      h.moveToken.mockClear();
      s.scatterInRoom("elsewhere");
      expect(h.moveToken).not.toHaveBeenCalled();
    });
  });

  // The placement prompt's "Place all": foes only, the fight's room first, else outward from the map's middle.
  describe("place all", () => {
    const IMAGE = { w: 100, h: 100 };
    function liveWith(tokens: RunCombatant[], focus: string | null, mode: "dm" | "follower" = "dm") {
      h.regions.value = [{ region_role: "space", space_location_id: "r2", cells: ["5,5", "6,5", "5,6", "6,6"] }];
      h.surface.value = { ...(h.surface.value as object), focusRoomId: focus };
      h.liveState.value = { encounter_id: "e1", combatants_live: tokens, current_round: 1, active_combatant_index: 0, started_at: "2026-01-01T00:00:00Z" };
      h.moveToken.mockClear();
      return setup(mode, IMAGE);
    }
    const moved = () => h.moveToken.mock.calls as unknown as [string, { x: number; y: number }][];

    // Bug caught: Place all seating a hero the players move themselves.
    it("seats the foes and never a player", () => {
      const s = liveWith([combatant("orc"), { ...combatant("pc"), type: "player" }], null);
      s.placeAll();
      expect(moved().map(([id]) => id)).toEqual(["orc"]);
    });

    // Bug caught: ignoring the room the fight was set in and seating foes at the map's middle.
    it("uses the fight's own room when there is one", () => {
      const s = liveWith([combatant("orc")], "r2");
      s.placeAll();
      const [id, at] = moved()[0];
      expect(id).toBe("orc");
      expect(at.x).toBeGreaterThanOrEqual(5);
      expect(at.y).toBeGreaterThanOrEqual(5);
    });

    it("stands nobody on impassable ground in the map's middle (#1482)", () => {
      const s = liveWith([combatant("orc")], null);
      s.placeAll();
      const middle = moved()[0][1];
      h.zoneGround.value = { difficult: new Set(), impassable: new Set([`${middle.x},${middle.y}`]) };
      h.moveToken.mockClear();
      s.placeAll();
      expect(moved()[0][1]).not.toEqual(middle);
    });

    // Bug caught: with no room, foes stacked on one square or left in the tray.
    it("without a room sets foes down outward from the map's middle, none on another", () => {
      const s = liveWith([combatant("orc"), combatant("imp"), combatant("bat", { x: 4, y: 4 })], null);
      s.placeAll();
      const spots = moved();
      expect(spots.map(([id]) => id).sort()).toEqual(["imp", "orc"]);
      const keys = spots.map(([, at]) => `${at.x},${at.y}`);
      expect(new Set(keys).size).toBe(2);
      expect(keys).not.toContain("4,4");
      for (const [, at] of spots) expect(Math.hypot(at.x - 4.5, at.y - 4.5)).toBeLessThan(3);
    });

    // Bug caught: a follower window writing positions.
    it("does nothing in a follower window", () => {
      const s = liveWith([combatant("orc")], null, "follower");
      s.placeAll();
      expect(moved()).toEqual([]);
    });

    // Bug caught: the prompt asking again for a fight begun afresh, or never telling fights apart.
    it("keys the question to the fight's start", () => {
      const s = liveWith([combatant("orc")], null);
      expect(s.fightKey.value).toBe("e1:2026-01-01T00:00:00Z");
    });
  });
});
