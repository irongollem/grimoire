import { describe, expect, it } from "vitest";
import { padAccessibleName } from "./deckPadLook";
import { fixtureCell } from "./deckFixtures";

describe("padAccessibleName", () => {
  it("says the mode word, not the old Ableton words", () => {
    // Bug: the label kept "Trigger: plays once..." after the face switched to "Once".
    const label = padAccessibleName(fixtureCell({ name: "Rain on stone", kind: "sound", category: "ambient", modeWord: "Loops", light: "ready" }), "play");
    expect(label).toBe("Rain on stone, Ambience track. Loops. ready.");
  });

  it("says the tool's action instead of the mode word while a tool is active", () => {
    expect(padAccessibleName(fixtureCell({ modeWord: "Once" }), "stop")).toContain("Press to stop it");
  });

  it("tells a screen reader when the live mix differs from the saved pad, and only then", () => {
    // Bug: the dot is visual, so a non-sighted DM never learned the pad had unsaved mix changes.
    expect(padAccessibleName(fixtureCell({ mixDiffers: true }), "play")).toContain("settings differ from the saved pad");
    expect(padAccessibleName(fixtureCell({ mixDiffers: false }), "play")).not.toContain("differ");
  });
});
