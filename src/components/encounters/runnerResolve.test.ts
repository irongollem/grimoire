// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import type { TurnRun } from "@/composables/encounters/useFightCommands";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { useRunnerRollVisibility } from "@/composables/encounters/useRunnerRollVisibility";
import { createRunnerTakeTurn } from "./runnerResolve";

const reply: TurnRun = { turn: null, outcomes: [], provokedPlayer: [], reactionOffered: null, reactionOfferId: null };

describe("createRunnerTakeTurn", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    useRunnerRollVisibility().hidden.value = false;
  });

  // Bug caught: the chip said "Rolls hidden" while a server-played turn still posted every roll to the players' log.
  it("sends the chip's hidden state with the turn, and remembers it for the result", async () => {
    const takeTurn = vi.fn().mockResolvedValue(reply);
    const t = createRunnerTakeTurn(takeTurn, String);
    useRunnerRollVisibility().hidden.value = true;
    await t.run("ogre");
    expect(takeTurn).toHaveBeenCalledWith("ogre", undefined, { hideRolls: true });
    expect(t.hidden.ogre).toBe(true);
    useRunnerRollVisibility().hidden.value = false;
    await t.run("ogre");
    expect(takeTurn).toHaveBeenLastCalledWith("ogre", undefined, { hideRolls: false });
    expect(t.hidden.ogre).toBe(false);
  });

  // Bug caught: the request clearing while the playback still ran, so autopilot passed the turn mid-animation.
  it("keeps the request pending until the playback is done, and hands it the combatants as they were before", async () => {
    const store = useEncounterRunStore();
    store.combatants = [{ instance_id: "fresco", hp: 10 } as never];
    let finish!: () => void;
    const after = vi.fn().mockReturnValue(new Promise<void>((r) => { finish = r; }));
    const takeTurn = vi.fn().mockImplementation(async () => { store.combatants[0].hp = 3; return reply; });
    const t = createRunnerTakeTurn(takeTurn, String, after);
    const done = t.run("ogre");
    await vi.waitFor(() => expect(after).toHaveBeenCalled());
    expect(t.pending.ogre).toBe(true);
    expect(t.results.ogre).toEqual(reply);
    expect(after.mock.calls[0][1][0].hp).toBe(10);
    finish();
    await done;
    expect(t.pending.ogre).toBeUndefined();
  });
});
