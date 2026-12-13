// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { effectScope } from "vue";
import { PLAY_LIST_DEFAULT, PLAY_LIST_HEIGHT_KEY, PLAY_LIST_MIN, usePlayListSplit } from "./usePlayListSplit";

function make(column = 900) {
  const scope = effectScope();
  const split = scope.run(() => usePlayListSplit(() => column))!;
  return { split, scope };
}

describe("usePlayListSplit", () => {
  beforeEach(() => localStorage.clear());

  it("starts at the default of about eight rows", () => {
    expect(make().split.height.value).toBe(PLAY_LIST_DEFAULT);
  });

  it("never grows past the column minus the tray's room (the tray would be squeezed out)", () => {
    const { split } = make(500);
    split.nudge(1);
    split.nudge(1);
    expect(split.height.value).toBe(404);
  });

  it("never shrinks below the minimum (the list would vanish)", () => {
    const { split } = make();
    for (let i = 0; i < 40; i++) split.nudge(-1);
    expect(split.height.value).toBe(PLAY_LIST_MIN);
  });

  it("clamps a stored height to a shorter window without rewriting the stored choice", () => {
    localStorage.setItem(PLAY_LIST_HEIGHT_KEY, "800");
    expect(make(500).split.height.value).toBe(404);
    expect(localStorage.getItem(PLAY_LIST_HEIGHT_KEY)).toBe("800");
  });

  it("persists under its key and a second instance reads it back", async () => {
    const { split } = make();
    split.nudge(-1);
    await Promise.resolve();
    expect(localStorage.getItem(PLAY_LIST_HEIGHT_KEY)).toBe(String(PLAY_LIST_DEFAULT - 24));
    expect(make().split.height.value).toBe(PLAY_LIST_DEFAULT - 24);
  });

  it("reset puts the default back", () => {
    const { split } = make();
    split.nudge(-1);
    split.reset();
    expect(split.height.value).toBe(PLAY_LIST_DEFAULT);
  });
});
