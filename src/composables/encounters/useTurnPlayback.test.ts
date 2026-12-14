import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope } from "vue";
import type { TurnRun } from "@/composables/encounters/useFightCommands";
import type { ResolvedAction } from "@/rules/fight/fightState";
import type { RunCombatant } from "@/types/encounter.types";

const reduced = vi.hoisted(() => ({ value: false }));
vi.mock("@/lib/motion", async (orig) => ({ ...(await orig<typeof import("@/lib/motion")>()), prefersReducedMotion: () => reduced.value }));

import { PLAYBACK_BEAT_MS, PLAYBACK_OUTCOME_MS, useTurnPlayback } from "./useTurnPlayback";

const combatant = (id: string, hp: number) => ({ instance_id: id, hp, name: id }) as unknown as RunCombatant;
const hit = (targetId: string): ResolvedAction => ({ kind: "attack", attackerId: "ogre", targetId, action: "Club", hit: true }) as unknown as ResolvedAction;
function run(outcomes: ResolvedAction[], path?: { x: number; y: number }[]): TurnRun {
  return {
    turn: { instanceId: "ogre", optionId: "o", kind: "attack", summary: "s", reason: "r", picked: "rules", ...(path ? { path } : {}) },
    outcomes, provokedPlayer: [], reactionOffered: null, reactionOfferId: null,
  };
}
const before = [combatant("ogre", 20), combatant("fresco", 10)];
const walkPath = [{ x: 0, y: 0 }, { x: 1, y: 0 }];

beforeEach(() => { vi.useFakeTimers(); reduced.value = false; });
afterEach(() => vi.useRealTimers());

describe("useTurnPlayback", () => {
  it("fails if the stages do not run walk, beat, dice one at a time, beat, then land", async () => {
    const pb = useTurnPlayback();
    const done = pb.play(run([hit("fresco"), hit("fresco")], walkPath), before);
    expect(pb.stage.value).toBe("moving");
    expect(pb.walk.value?.id).toBe("ogre");
    pb.slideEnded("ogre");
    await vi.advanceTimersByTimeAsync(0);
    expect(pb.walk.value).toBeNull();
    expect(pb.stage.value).toBe("moving"); // the beat
    await vi.advanceTimersByTimeAsync(PLAYBACK_BEAT_MS);
    expect(pb.stage.value).toBe("rolling");
    expect(pb.shownOutcomes.value).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(PLAYBACK_OUTCOME_MS);
    expect(pb.shownOutcomes.value).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(PLAYBACK_OUTCOME_MS);
    expect(pb.stage.value).toBe("rolling"); // the beat before the damage
    await vi.advanceTimersByTimeAsync(PLAYBACK_BEAT_MS);
    expect(pb.stage.value).toBe("landed");
    await done;
  });

  it("fails if the hit points move before the damage lands", async () => {
    const pb = useTurnPlayback();
    void pb.play(run([hit("fresco")]), before);
    expect(pb.heldHp.value.get("fresco")).toBe(10);
    expect(pb.heldHp.value.has("fresco")).toBe(true);
    await vi.advanceTimersByTimeAsync(PLAYBACK_OUTCOME_MS + PLAYBACK_BEAT_MS);
    expect(pb.stage.value).toBe("landed");
    expect(pb.heldHp.value.size).toBe(0);
  });

  it("fails if a slide that never reports back stalls the turn", async () => {
    const pb = useTurnPlayback();
    void pb.play(run([], walkPath), before);
    await vi.advanceTimersByTimeAsync(5000);
    expect(pb.stage.value).toBe("landed");
  });

  it("fails if only the first three outcomes are paced and the rest are not shown with the third", async () => {
    const pb = useTurnPlayback();
    void pb.play(run([hit("a"), hit("b"), hit("c"), hit("d"), hit("e")]), before);
    expect(pb.shownOutcomes.value).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(PLAYBACK_OUTCOME_MS * 2);
    expect(pb.shownOutcomes.value).toHaveLength(5);
  });

  it("fails if skip leaves anything held or hidden", async () => {
    const pb = useTurnPlayback();
    const done = pb.play(run([hit("fresco"), hit("fresco")], walkPath), before);
    pb.skip();
    expect(pb.stage.value).toBe("landed");
    expect(pb.heldHp.value.size).toBe(0);
    expect(pb.walk.value).toBeNull();
    expect(pb.shownOutcomes.value).toHaveLength(2);
    await done;
    await vi.advanceTimersByTimeAsync(5000);
    expect(pb.stage.value).toBe("landed");
  });

  it("fails if a second play lets the first one's timers land its own state", async () => {
    const pb = useTurnPlayback();
    void pb.play(run([hit("fresco")]), before);
    void pb.play(run([hit("ogre")]), before);
    expect(pb.heldHp.value.has("fresco")).toBe(false);
    expect(pb.heldHp.value.get("ogre")).toBe(20);
    await vi.advanceTimersByTimeAsync(PLAYBACK_OUTCOME_MS + PLAYBACK_BEAT_MS);
    expect(pb.stage.value).toBe("landed");
  });

  it("fails if a screen that goes away mid-play leaves a row on its old hit points", async () => {
    const scope = effectScope();
    const pb = scope.run(() => useTurnPlayback())!;
    void pb.play(run([hit("fresco")]), before);
    expect(pb.heldHp.value.size).toBe(2);
    scope.stop();
    expect(pb.heldHp.value.size).toBe(0);
  });

  it("fails if reduced motion still slides the token", async () => {
    reduced.value = true;
    const pb = useTurnPlayback();
    void pb.play(run([hit("fresco")], walkPath), before);
    expect(pb.walk.value).toBeNull();
    expect(pb.stage.value).toBe("rolling");
  });

  it("fails if a turn that did and moved nothing holds or waits", async () => {
    const pb = useTurnPlayback();
    await pb.play({ ...run([]), turn: null }, before);
    expect(pb.stage.value).toBe("idle");
  });
});
