import { describe, expect, it } from "vitest";
import { chooseHooks, hookNudge, hooksSection, MAX_HOOKS, quietTurns, type Hook } from "./hooks";
import type { StoredTurn } from "./transcript";

const hook = (n: number, over: Partial<Hook> = {}): Hook => ({ questId: `q${n}`, title: `Quest ${n}`, giver: null, place: null, placeId: null, entryBeatId: `b${n}`, ...over });

const said = (seq: number, kind: "say" | "do" | "ask" | "correct" = "say"): StoredTurn => ({ seq, role: "user", blocks: [{ type: "text", text: "x", player: { kind, text: "x" } }] });
const call = (seq: number, name: string, id = `c${seq}`): StoredTurn => ({ seq, role: "assistant", blocks: [{ type: "tool_call", id, name, input: {} }] });
const result = (seq: number, callId: string, isError: boolean): StoredTurn => ({ seq, role: "user", blocks: [{ type: "tool_result", callId, content: "r", isError }] });

describe("chooseHooks", () => {
  // Bug caught: the party's own inn offered after a quest three towns away, or the list unbounded.
  it("puts the party's place first, then the places above it, then the rest by title, at most five", () => {
    const hooks = [
      hook(1, { title: "Zed", placeId: "far" }),
      hook(2, { title: "Beta", placeId: "town" }),
      hook(3, { title: "Alpha", placeId: "inn" }),
      hook(4, { title: "Gamma", placeId: null }),
      hook(5, { title: "Delta", placeId: "far" }),
      hook(6, { title: "Aardvark", placeId: "far" }),
    ];
    const chosen = chooseHooks(hooks, ["inn", "town"]);
    expect(chosen.map((h) => h.title)).toEqual(["Alpha", "Beta", "Aardvark", "Delta", "Gamma"]);
    expect(chosen).toHaveLength(MAX_HOOKS);
  });
});

describe("hooksSection", () => {
  it("is empty with nothing to offer, so the state carries no section", () => {
    expect(hooksSection([])).toBe("");
  });

  it("names each quest with its id, its giver and its place only when it has them", () => {
    const text = hooksSection([hook(1, { giver: "Floss", place: "The Inn" }), hook(2)]);
    expect(text).toContain('- "Quest 1", given by Floss, at The Inn (quest id q1)');
    expect(text).toContain('- "Quest 2" (quest id q2)');
  });
});

describe("quietTurns", () => {
  // Bug caught: a tool result row (a user row with no words) counted as the player taking a turn.
  it("counts the player's says and dos, not tool results, asks or corrections", () => {
    expect(quietTurns([said(1), result(2, "x", false), said(3, "do"), said(4, "ask"), said(5, "correct")])).toBe(2);
  });

  // Bug caught: the count never reset, so a quest that just moved was nagged about at once.
  it("starts again after a quest move that was kept", () => {
    expect(quietTurns([said(1), said(3), call(4, "quest_route"), said(5)])).toBe(1);
  });

  // Bug caught: a refused quest call counted as the quest moving, so a narrator that kept failing silenced the nudge.
  it("does not start again after a quest call that was refused", () => {
    expect(quietTurns([said(1), call(2, "quest_beat", "k"), result(3, "k", true), said(4)])).toBe(2);
  });

  it("starts again after a thread was opened at the table", () => {
    expect(quietTurns([said(1), call(2, "take_up_quest"), said(3)])).toBe(1);
  });

  // Bug caught: the turn's own pressure clock ticking every turn counted as a quest moving, so the nudge never came.
  it("is not reset by the pressure clock", () => {
    expect(quietTurns([said(1), call(2, "pressure"), said(3)])).toBe(2);
  });

  it("reads rows in order whatever order they were given in", () => {
    expect(quietTurns([said(5), call(4, "quest_route"), said(1)])).toBe(1);
  });
});

describe("hookNudge", () => {
  const hooks = [hook(1)];
  // Boundary: the ruling begins at three quiet turns (app convention, #1419 4b).
  it("asks at three quiet turns and not at two", () => {
    expect(hookNudge({ quiet: 2, threadsRunning: 0, hooks })).toBe("");
    expect(hookNudge({ quiet: 3, threadsRunning: 0, hooks })).toBe("No quest has moved for 3 turns. Within the next two, let a character here offer one of the Hooks, in their own words.");
  });

  it("says how many turns it has been", () => {
    expect(hookNudge({ quiet: 7, threadsRunning: 0, hooks })).toContain("for 7 turns");
  });

  // Bug caught: asking a character for more work while a quest is running.
  it("asks nothing while a thread is running", () => {
    expect(hookNudge({ quiet: 9, threadsRunning: 1, hooks })).toBe("");
  });

  // Bug caught: an unreadable quest read taken as none running, so the nudge came with a quest under way.
  it("asks nothing when the quests could not be read", () => {
    expect(hookNudge({ quiet: 9, threadsRunning: null, hooks })).toBe("");
  });

  // Bug caught: asking for work to be offered when there is none to offer.
  it("asks nothing when there are no hooks", () => {
    expect(hookNudge({ quiet: 9, threadsRunning: 0, hooks: [] })).toBe("");
  });
});
