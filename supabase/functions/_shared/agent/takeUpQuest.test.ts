import { describe, expect, it } from "vitest";
import type { Hook } from "./hooks";
import type { QuestMove } from "./quests";
import { planTakeUp } from "./takeUpQuest";

const hooks: Hook[] = [{ questId: "q1", title: "The rats", giver: null, place: null, placeId: null, entryBeatId: "b1" }];

describe("planTakeUp", () => {
  it("opens a thread at the quest's entry beat, labelled with its title", () => {
    expect(planTakeUp(hooks, [], { quest_id: "q1" })).toMatchObject({
      ok: true,
      move: { kind: "open", questId: "q1", beatId: "b1", label: "The rats", reason: "Taken up at the table" },
    });
  });

  // Bug caught: any id the model wrote opened a thread, in a quest nobody had offered.
  it("refuses a quest that is not among the hooks, naming the Hooks", () => {
    const planned = planTakeUp(hooks, [], { quest_id: "other" });
    expect(planned).toMatchObject({ ok: false });
    expect(planned.ok ? "" : planned.error).toContain("Hooks");
  });

  // Bug caught: a missing or non-text id passing as a quest.
  it.each([{}, { quest_id: 7 }, { quest_id: "  " }])("refuses an input with no usable quest_id (%j)", (input) => {
    expect(planTakeUp(hooks, [], input)).toMatchObject({ ok: false });
  });

  // Bug caught: two calls in one reply opened two threads.
  it("queues nothing a second time for the same quest", () => {
    const queued: QuestMove[] = [{ kind: "open", questId: "q1", beatId: "b1", label: "The rats", reason: "Taken up at the table" }];
    expect(planTakeUp(hooks, queued, { quest_id: "q1" })).toMatchObject({ ok: true, move: null });
  });
});
