import { describe, expect, it } from "vitest";
import {
  arrivalKey,
  dismissArrivals,
  dismissLevel,
  emptyArrivals,
  emptyLevels,
  trackArrivals,
  trackLevels,
  type ArrivalRow,
  type LevelMember,
} from "./arrivals";

const row = (id: string, at = "2026-12-01T10:00:00Z", kind = "npc"): ArrivalRow => ({ kind, entity_id: id, revealed_at: at });
const keys = (rows: readonly ArrivalRow[]) => rows.map((r) => r.entity_id);

describe("trackArrivals", () => {
  // Bug caught: opening the app with five unread reveals popped five cards at once.
  it("treats the first settled set as backlog", () => {
    const s = trackArrivals(emptyArrivals<ArrivalRow>(), "c1", [row("a"), row("b")]);
    expect(s.queue).toEqual([]);
  });

  // Bug caught: an empty list that is only "still loading" became the baseline, so the whole backlog popped on arrival.
  it("does not baseline while the data has not arrived", () => {
    const s = trackArrivals(emptyArrivals<ArrivalRow>(), "c1", undefined);
    expect(s.baselined).toBe(false);
    expect(trackArrivals(s, "c1", [row("a"), row("b")]).queue).toEqual([]);
  });

  // Bug caught: a reveal while the player was looking made no card.
  it("queues what arrives after the baseline", () => {
    let s = trackArrivals(emptyArrivals<ArrivalRow>(), "c1", [row("a")]);
    s = trackArrivals(s, "c1", [row("a"), row("b", "2026-12-01T11:00:00Z")]);
    expect(keys(s.queue)).toEqual(["b"]);
  });

  // Bug caught: a refetch, or a reconnect, announced the same reveal again.
  it("never re-adds a key it has seen, dismissed or not", () => {
    let s = trackArrivals(emptyArrivals<ArrivalRow>(), "c1", [row("a")]);
    s = trackArrivals(s, "c1", [row("a"), row("b")]);
    s = dismissArrivals(s, [arrivalKey(row("b"))]);
    s = trackArrivals(s, "c1", [row("a"), row("b")]);
    expect(s.queue).toEqual([]);
    s = trackArrivals(s, "c1", [row("a")]);
    s = trackArrivals(s, "c1", [row("a"), row("b")]);
    expect(s.queue).toEqual([]);
  });

  // Bug caught: a card stayed on screen for a thing the player had already read on another device.
  it("drops a queued card that became read elsewhere", () => {
    let s = trackArrivals(emptyArrivals<ArrivalRow>(), "c1", []);
    s = trackArrivals(s, "c1", [row("b")]);
    s = trackArrivals(s, "c1", []);
    expect(s.queue).toEqual([]);
  });

  // Bug caught: switching campaign popped the other campaign's whole backlog.
  it("starts a new baseline when the scope changes", () => {
    let s = trackArrivals(emptyArrivals<ArrivalRow>(), "c1", [row("a")]);
    s = trackArrivals(s, "c2", [row("x"), row("y")]);
    expect(s.queue).toEqual([]);
    expect(trackArrivals(s, "c2", [row("x"), row("y"), row("z")]).queue).toHaveLength(1);
  });

  // Bug caught: a stale queue from the other campaign survived the switch while the new data loaded.
  it("clears the queue when the scope changes before data arrives", () => {
    let s = trackArrivals(emptyArrivals<ArrivalRow>(), "c1", []);
    s = trackArrivals(s, "c1", [row("b")]);
    expect(trackArrivals(s, "c2", undefined).queue).toEqual([]);
  });

  // Bug caught: revealing the same person again after unsharing never popped, because only the id was remembered.
  it("announces the same thing revealed again at a new moment", () => {
    let s = trackArrivals(emptyArrivals<ArrivalRow>(), "c1", [row("a", "t1")]);
    s = trackArrivals(s, "c1", [row("a", "t2")]);
    expect(keys(s.queue)).toEqual(["a"]);
  });
});

const member = (id: string, unspent: number, level = 4): LevelMember => ({ id, name: `Hero ${id}`, level, unspent_levels: unspent });

describe("trackLevels", () => {
  // Bug caught: a character who already had a level to spend when the app opened got a level moment.
  it("does not announce the baseline", () => {
    expect(trackLevels(emptyLevels(), "c1", [member("m1", 1)]).queue).toEqual([]);
  });

  // Bug caught: a granted level made no moment.
  it("announces an increase in unspent levels", () => {
    let s = trackLevels(emptyLevels(), "c1", [member("m1", 0)]);
    s = trackLevels(s, "c1", [member("m1", 1, 5)]);
    expect(s.queue).toEqual([{ memberId: "m1", name: "Hero m1", level: 5 }]);
  });

  // Bug caught: spending the level (the wizard) read as a change worth announcing, or left the moment up.
  it("does not announce a decrease and withdraws a moment for a level now spent", () => {
    let s = trackLevels(emptyLevels(), "c1", [member("m1", 0)]);
    s = trackLevels(s, "c1", [member("m1", 1, 5)]);
    s = trackLevels(s, "c1", [member("m1", 0, 5)]);
    expect(s.queue).toEqual([]);
  });

  // Bug caught: undoing a spent level, which gives it back to spend, popped "You've gained a level".
  it("does not announce a spent level undone", () => {
    let s = trackLevels(emptyLevels(), "c1", [member("m1", 0, 5)]);
    s = trackLevels(s, "c1", [member("m1", 1, 5)]);
    expect(s.queue).toEqual([]);
  });

  // Bug caught: a level the DM took back stayed on the player's screen beside another still held.
  it("withdraws a moment for a level taken back", () => {
    let s = trackLevels(emptyLevels(), "c1", [member("m1", 1, 5)]);
    s = trackLevels(s, "c1", [member("m1", 2, 6)]);
    s = trackLevels(s, "c1", [member("m1", 1, 5)]);
    expect(s.queue).toEqual([]);
  });

  // Bug caught: creating a character with starting levels popped "You've gained a level".
  it("does not announce a character it has not seen", () => {
    let s = trackLevels(emptyLevels(), "c1", [member("m1", 0)]);
    s = trackLevels(s, "c1", [member("m1", 0), member("m2", 2)]);
    expect(s.queue).toEqual([]);
  });

  // Bug caught: two grants in a row queued two moments, the first with a stale number.
  it("keeps one moment per character with the newest level", () => {
    let s = trackLevels(emptyLevels(), "c1", [member("m1", 0, 4)]);
    s = trackLevels(s, "c1", [member("m1", 1, 5)]);
    s = trackLevels(s, "c1", [member("m1", 2, 6)]);
    expect(s.queue).toEqual([{ memberId: "m1", name: "Hero m1", level: 6 }]);
  });

  // Bug caught: switching character announced the other character's unspent level.
  it("resets on a new scope", () => {
    let s = trackLevels(emptyLevels(), "u:m1", [member("m1", 0)]);
    s = trackLevels(s, "u:m2", [member("m2", 3)]);
    expect(s.queue).toEqual([]);
  });

  // Bug caught: the Later button left the moment queued, so it came straight back.
  it("dismisses one character's moment", () => {
    let s = trackLevels(emptyLevels(), "c1", [member("m1", 0), member("m2", 0)]);
    s = trackLevels(s, "c1", [member("m1", 1, 5), member("m2", 1, 5)]);
    expect(dismissLevel(s, "m1").queue.map((q) => q.memberId)).toEqual(["m2"]);
  });
});
