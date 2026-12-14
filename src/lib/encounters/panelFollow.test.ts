import { describe, expect, it } from "vitest";
import { FOLLOWING, onRoster, onTurnChange, pick, shownId, statusOf, togglePin } from "./panelFollow";

describe("panelFollow", () => {
  it("fails if the panel does not open whoever's turn it is", () => {
    expect(shownId(FOLLOWING, "a")).toBe("a");
    expect(statusOf(FOLLOWING, "a")).toBe("follows");
  });

  it("fails if a pick outlives its turn", () => {
    const picked = pick(FOLLOWING, "b");
    expect(shownId(picked, "a")).toBe("b");
    expect(statusOf(picked, "a")).toBe("picked");
    expect(shownId(onTurnChange(picked), "c")).toBe("c");
  });

  it("fails if a pinned creature is dropped when the turn moves", () => {
    const pinned = togglePin(pick(FOLLOWING, "b"), "a");
    expect(statusOf(pinned, "a")).toBe("pinned");
    expect(shownId(onTurnChange(pinned), "c")).toBe("b");
  });

  it("fails if pinning the creature whose turn it is lets the panel move on", () => {
    const pinned = togglePin(FOLLOWING, "a");
    expect(shownId(onTurnChange(pinned), "c")).toBe("a");
  });

  it("fails if picking someone else carries the pin over", () => {
    const next = pick(togglePin(FOLLOWING, "a"), "b");
    expect(shownId(next, "a")).toBe("b");
    expect(next.pinned).toBe(false);
  });

  it("fails if picking the pinned creature again releases the pin", () => {
    expect(pick(togglePin(FOLLOWING, "a"), "a").pinned).toBe(true);
  });

  it("fails if unpinning stays on the old creature", () => {
    const unpinned = togglePin(togglePin(pick(FOLLOWING, "b"), "a"), "a");
    expect(shownId(unpinned, "a")).toBe("a");
    expect(statusOf(unpinned, "a")).toBe("follows");
  });

  it("fails if a departed creature stays shown or pinned", () => {
    const pinned = togglePin(pick(FOLLOWING, "b"), "a");
    expect(onRoster(pinned, ["a"])).toEqual(FOLLOWING);
    expect(onRoster(pick(FOLLOWING, "b"), ["a"])).toEqual(FOLLOWING);
    expect(onRoster(pinned, ["a", "b"])).toEqual(pinned);
  });

  it("fails if clearing the pick leaves it on the old creature", () => {
    expect(pick(pick(FOLLOWING, "b"), null)).toEqual(FOLLOWING);
  });

  it("fails if the lobby claims to follow a turn", () => {
    expect(statusOf(FOLLOWING, null)).toBeNull();
    expect(statusOf(pick(FOLLOWING, "b"), null)).toBeNull();
    expect(togglePin(FOLLOWING, null)).toEqual(FOLLOWING);
  });
});
