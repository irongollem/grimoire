import { describe, expect, it } from "vitest";
import {
  defaultMemorySessionId,
  groupMemoriesBySession,
  isInSummary,
} from "./npcMemories";

const m = (id: string, session_id: string | null, created_at: string) => ({ id, session_id, created_at });

describe("groupMemoriesBySession", () => {
  const sessions = [{ id: "s2" }, { id: "s1" }];

  it("orders groups by the log and memories oldest first, null group last", () => {
    const groups = groupMemoriesBySession(
      [m("a", null, "2026-01-01"), m("b", "s1", "2026-02-02"), m("c", "s2", "2026-03-02"), m("d", "s1", "2026-02-01"), m("e", "s2", "2026-03-01")],
      sessions,
    );
    expect(groups.map((g) => g.sessionId)).toEqual(["s2", "s1", null]);
    expect(groups[0].memories.map((x) => x.id)).toEqual(["e", "c"]);
    expect(groups[1].memories.map((x) => x.id)).toEqual(["d", "b"]);
  });

  it("keeps a memory whose session is unknown, after known sessions and before null", () => {
    const groups = groupMemoriesBySession([m("a", null, "2026-01-01"), m("x", "gone", "2026-01-02"), m("b", "s1", "2026-01-03")], sessions);
    expect(groups.map((g) => g.sessionId)).toEqual(["s1", "gone", null]);
  });

  it("omits sessions with no memories and handles an empty list", () => {
    expect(groupMemoriesBySession([], sessions)).toEqual([]);
  });
});

describe("defaultMemorySessionId", () => {
  it("prefers the running session", () => {
    expect(defaultMemorySessionId({ id: "run" }, [{ id: "s1", started_at: "x", played_on: null }])).toBe("run");
  });
  it("falls back to the newest played session", () => {
    const log = [
      { id: "planned", started_at: null, played_on: null },
      { id: "logged", started_at: null, played_on: "2026-01-01" },
      { id: "older", started_at: "2025-01-01T00:00:00Z", played_on: null },
    ];
    expect(defaultMemorySessionId(null, log)).toBe("logged");
  });
  it("counts a session that was started but never given a played date as played", () => {
    const log = [
      { id: "started", started_at: "2026-02-01T00:00:00Z", played_on: null },
      { id: "logged", started_at: null, played_on: "2026-01-01" },
    ];
    expect(defaultMemorySessionId(null, log)).toBe("started");
  });
  it("is null with nothing played", () => {
    expect(defaultMemorySessionId(null, [])).toBeNull();
    expect(defaultMemorySessionId(null, [{ id: "p", started_at: null, played_on: null }])).toBeNull();
  });
});

const summary = { covers_until: "2026-12-01T12:00:00Z" };

describe("isInSummary", () => {
  // Bug caught: a keystone reading as folded, so the Memory tab told the DM a pinned memory had aged out.
  it("never calls a keystone folded", () => {
    expect(isInSummary({ keystone: true, created_at: "2026-11-01T00:00:00Z" }, summary)).toBe(false);
  });

  // Bug caught: off-by-one at the mark. The fold's own last memory is AT covers_until and is folded (memoryLayers.ts
  // takes `> covers_until` as unfolded); one moment later is not.
  it("folds a memory at the mark, and not one after it", () => {
    expect(isInSummary({ keystone: false, created_at: "2026-12-01T12:00:00Z" }, summary)).toBe(true);
    expect(isInSummary({ keystone: false, created_at: "2026-12-01T12:00:01Z" }, summary)).toBe(false);
  });

  // Bug caught: everything reading as folded before any summary exists (a null mark compared as 0).
  it("folds nothing without a summary or a mark", () => {
    expect(isInSummary({ keystone: false, created_at: "2020-01-01T00:00:00Z" }, null)).toBe(false);
    expect(isInSummary({ keystone: false, created_at: "2020-01-01T00:00:00Z" }, { covers_until: null })).toBe(false);
  });
});
