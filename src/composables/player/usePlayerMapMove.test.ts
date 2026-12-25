import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed, effectScope, ref } from "vue";
import { MAP_LIVE_VERSION, type MapLive } from "@/types/mapLive.types";
import type { RunCombatant } from "@/types/encounter.types";

const write = vi.hoisted(() => vi.fn(async (_id: string, _instance: string, _at: { x: number; y: number }) => {}));
const live = vi.hoisted(() => ({ state: null as unknown as { value: unknown } }));
vi.mock("@/composables/encounters/useEncounterLive", async () => {
  const { shallowRef } = await import("vue");
  live.state = shallowRef(null);
  return { liveState: live.state, updateCombatantPosition: write };
});
vi.mock("@/composables/encounters/useCombatantSpeeds", () => ({ useCombatantSpeeds: () => ({ walkingFeetOf: () => 30 }) }));
vi.mock("@/composables/monsters/usePlayerMonstersByIds", () => ({ usePlayerMonstersByIds: () => ({ data: { value: new Map() } }) }));
vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: { value: [] } }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: vi.fn() }) }));
vi.mock("@/composables/rules/useRuleset", async () => {
  const { ref: r } = await import("vue");
  return { useTableRuleset: () => ({ ruleset: r("2024") }) };
});

import { usePlayerMapMove } from "./usePlayerMapMove";

const token = (instance_id: string, x: number, y: number, extra: Partial<RunCombatant> = {}) =>
  ({ instance_id, name: instance_id, type: "monster", faction_id: "enemy", hp: 10, max_hp: 10, conditions: [], position: { x, y }, ...extra }) as RunCombatant;

const drawing = (walls: MapLive["walls"]): MapLive => ({
  version: MAP_LIVE_VERSION, darkness: "daylight", groups: [], lights: [], sprites: [], walls, doors: [], solid: [],
});
// A wall down x=3 from the top to y=4, between the player at (1,1) and (5,1).
const WALLED = drawing([{ id: "w", a: [3, 0], b: [3, 4] }]);

function setup(map: MapLive | null = WALLED, others: RunCombatant[] = [], difficult: string[] = [], impassable: string[] = []) {
  const me = token("p-1", 1, 1, { type: "player", faction_id: "players" });
  live.state.value = { id: "state", current_round: 1, combatants_live: [me, ...others] };
  const move = effectScope().run(() =>
    usePlayerMapMove(computed(() => "p-1"), ref("p-1"), {
      live: map,
      doorStates: [],
      grid: { cols: 10, rows: 10 },
      seen: () => [me, ...others],
      zones: { difficult: new Set(difficult), impassable: new Set(impassable) },
    }),
  );
  if (!move) throw new Error("no scope");
  return move;
}

describe("usePlayerMapMove", () => {
  beforeEach(() => write.mockClear());

  it("moves a token dropped over open ground at once", () => {
    const m = setup();
    expect(m.onOwnTokenDropped("p-1", { x: 1, y: 6 })).toBe(true);
    expect(write).toHaveBeenCalledWith("state", "p-1", { x: 1, y: 6 });
    expect(m.pending.value).toBeNull();
  });

  it("asks instead of moving a token dropped beyond a wall", () => {
    const m = setup();
    expect(m.onOwnTokenDropped("p-1", { x: 5, y: 1 })).toBe(false);
    expect(write).not.toHaveBeenCalled();
    expect(m.pending.value?.straight?.plan.to).toEqual({ x: 5, y: 1 });
    expect(m.pickedSet.value?.has("p-1")).toBe(true);
  });

  it("slides its own token along the way round, and straight when it goes straight", async () => {
    const m = setup();
    m.onOwnTokenDropped("p-1", { x: 5, y: 1 });
    const walking = m.confirmMove("walk");
    const path = m.ownWalk.value;
    await walking;
    expect(path?.[0]).toEqual({ x: 1, y: 1 });
    expect(path?.at(-1)).toEqual({ x: 5, y: 1 });
    expect(path?.length).toBeGreaterThan(5);

    m.onOwnTokenDropped("p-1", { x: 5, y: 1 });
    await m.confirmMove("straight");
    expect(m.ownWalk.value).toBeNull();
    expect(write).toHaveBeenLastCalledWith("state", "p-1", { x: 5, y: 1 });
  });

  it("keeps its way until its own slide ends, and drops it when the move fails", async () => {
    const m = setup();
    m.onOwnTokenDropped("p-1", { x: 5, y: 1 });
    await m.confirmMove("walk");
    m.endOwnWalk("ogre");
    expect(m.ownWalk.value).not.toBeNull();
    m.endOwnWalk("p-1");
    expect(m.ownWalk.value).toBeNull();

    write.mockRejectedValueOnce(new Error("offline"));
    m.onOwnTokenDropped("p-1", { x: 5, y: 1 });
    await m.confirmMove("walk");
    expect(m.ownWalk.value).toBeNull();
  });

  it("charges a large creature for squeezing along an open line between two walls", () => {
    const m = setup(drawing([{ id: "n", a: [0, 2], b: [9, 2] }]), []);
    live.state.value = { id: "state", current_round: 1, combatants_live: [token("p-1", 1, 1, { type: "player", faction_id: "players", size: "large" } as Partial<RunCombatant>)] };
    m.target.value = { x: 5, y: 2 };
    expect(m.pending.value?.straight).toBeNull();
    expect(m.pending.value?.walk?.plan.feet).toBe(30);
  });

  // The wall is far off, so only the creature at (3,1) can be in the way.
  const FAR = drawing([{ id: "far", a: [9, 8], b: [9, 9] }]);
  const straightOffered = (other: RunCombatant) => {
    const m = setup(FAR, [other]);
    m.target.value = { x: 5.5, y: 1.5 };
    return Boolean(m.pending.value?.straight);
  };

  it("goes round an enemy the player is shown", () => {
    expect(straightOffered(token("ogre", 3, 1))).toBe(true);
  });

  it("goes round nobody on a map with nothing drawn", () => {
    const m = setup(drawing([]), [token("ogre", 3, 1)]);
    m.target.value = { x: 5.5, y: 1.5 };
    expect(m.pending.value?.straight).toBeNull();
  });

  it("counts slow ground on a picture nobody drew on", () => {
    const m = setup(null, [], ["2,1"]);
    m.target.value = { x: 4.5, y: 1.5 };
    expect(m.pending.value?.walk?.plan.feet).toBe(20);
  });

  // #1482: on a map with nothing drawn, impassable ground alone must still bend the way and offer going straight.
  it("goes round impassable ground on a picture nobody drew on", () => {
    const m = setup(null, [], [], ["3,0", "3,1", "3,2"]);
    m.target.value = { x: 5.5, y: 1.5 };
    expect(m.pending.value?.walk).toBeTruthy();
    expect(m.pending.value?.walk?.line.steps).not.toContainEqual({ x: 3, y: 1 });
    expect(m.pending.value?.straight?.plan.feet).toBe(20);
  });

  it("finds no way on foot onto impassable ground, only straight there", () => {
    const m = setup(null, [], [], ["3,1"]);
    m.target.value = { x: 3.5, y: 1.5 };
    expect(m.pending.value?.walk).toBeNull();
    expect(m.pending.value?.straight?.plan.feet).toBe(10);
  });

  it.each<[string, Partial<RunCombatant>]>([
    ["an unseen one", { reveal_state: "unseen" }],
    ["a hidden one", { reveal_state: "hidden" }],
    ["one that took the Hide action", { conditions: [{ name: "Hidden" }] as RunCombatant["conditions"] }],
    ["a downed one", { hp: 0 }],
  ])("does not bend the path round %s", (_name, extra) => {
    expect(straightOffered(token("ogre", 3, 1, extra))).toBe(false);
  });
});
