import { describe, expect, it } from "vitest";
import type { SoundboardPad } from "@/types/sound.types";
import { draftFromPad, fadeMsFromText, moveId, padPatch } from "./padSettingsModel";

const pad: SoundboardPad = {
  id: "p", campaign_id: "c", user_id: "u", page_id: "pg", lane: 0, grid_row: 0, playlist_id: null, name: null,
  launch_mode: null, loop: null, volume: 1, fade_in_ms: null, fade_out_ms: null, vary: false, velocity: false,
  repeat_ms: 500, effect: null, created_at: "", updated_at: "",
};

describe("padPatch", () => {
  it("writes nothing for a pad the DM did not change, so defaults keep following the kind", () => {
    // Bug: saving the effective loop/mode would freeze a pad's defaults forever.
    const draft = draftFromPad(pad, "effects", "sound");
    expect(padPatch(draft, pad, "effects", "sound")).toEqual({});
  });

  it("saves an emptied name as null", () => {
    const named = { ...pad, name: "Slam" };
    const draft = { ...draftFromPad(named, "effects", "sound"), name: "   " };
    expect(padPatch(draft, named, "effects", "sound")).toEqual({ name: null });
  });

  it("stores a loop that differs from the default, as true or false", () => {
    const draft = { ...draftFromPad(pad, "effects", "sound"), loop: true };
    expect(padPatch(draft, pad, "effects", "sound")).toEqual({ loop: true });
  });

  it("writes a chosen effect, and writes null when it is put back to as recorded", () => {
    // Bug: "As recorded" saved the string "none" into a column that means it with null, or a changed effect was dropped.
    const picked = { ...draftFromPad(pad, "effects", "sound"), effect: "underwater" as const };
    expect(padPatch(picked, pad, "effects", "sound")).toEqual({ effect: "underwater" });
    const wet = { ...pad, effect: "underwater" as const };
    const cleared = { ...draftFromPad(wet, "effects", "sound"), effect: "none" as const };
    expect(padPatch(cleared, wet, "effects", "sound")).toEqual({ effect: null });
  });

  it("does not rewrite an effect the pad already has", () => {
    // Bug: every autosave re-sent the effect, so an edit of the volume carried a stale effect over a newer one.
    const wet = { ...pad, effect: "cave" as const };
    expect(padPatch(draftFromPad(wet, "effects", "sound"), wet, "effects", "sound")).toEqual({});
  });

  it("writes the chosen launch mode", () => {
    const draft = { ...draftFromPad(pad, "effects", "sound"), mode: "gate" as const };
    expect(padPatch(draft, pad, "effects", "sound")).toEqual({ launch_mode: "gate" });
  });

  it("clamps the repeat beat to what the database allows", () => {
    const draft = { ...draftFromPad(pad, "effects", "sound"), repeatMs: 20 };
    expect(padPatch(draft, pad, "effects", "sound")).toEqual({ repeat_ms: 100 });
  });
});

describe("fadeMsFromText", () => {
  it("turns seconds into milliseconds and empty into null", () => {
    expect(fadeMsFromText("1.5")).toBe(1500);
    expect(fadeMsFromText("")).toBeNull();
    expect(fadeMsFromText("abc")).toBeNull();
  });

  // Fails if the cap drifts above the database CHECK (20000): the save would be refused.
  it("clamps a 25 second fade to the 20 second the database allows", () => {
    expect(fadeMsFromText("25")).toBe(20000);
  });
});

describe("moveId", () => {
  it("moves one id and ignores a move off the list", () => {
    expect(moveId(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveId(["a", "b"], 0, 5)).toEqual(["a", "b"]);
  });
});
