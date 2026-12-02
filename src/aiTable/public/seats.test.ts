import { describe, expect, it } from "vitest";
import { allowedPresence, aiMaySpeak, defaultPresence, isPresence, type SpeechConsent } from "./seats";

const consent = (over: Partial<SpeechConsent>): SpeechConsent => ({ aiSpeaks: false, dmManaged: false, owned: false, claimed: false, ...over });

describe("who the AI may speak for", () => {
  // Bug caught (2 Dec 2026): a character nobody plays left mute because the switch was required of no one.
  it("speaks for a character nobody plays", () => {
    expect(aiMaySpeak(consent({}))).toBe(true);
  });
  // Bug caught: speaking for someone else's character without their player's word.
  it.each([["owned", { owned: true }], ["claimed", { claimed: true }]])("needs the player's word for a %s character", (_n, over) => {
    expect(aiMaySpeak(consent(over))).toBe(false);
    expect(aiMaySpeak(consent({ ...over, aiSpeaks: true }))).toBe(true);
  });
  // Bug caught: a DM-managed character with a stale owner treated as a player's.
  it("treats a DM-managed character as nobody's", () => {
    expect(aiMaySpeak(consent({ dmManaged: true, owned: true }))).toBe(true);
  });
});

describe("seats", () => {
  it("defaults to speaking where allowed and present where not", () => {
    expect(defaultPresence(consent({}))).toBe("speaking");
    expect(defaultPresence(consent({ owned: true }))).toBe("present");
  });
  // Bug caught: the clip also turning away or present into something else.
  it("clips only speaking", () => {
    const no = consent({ owned: true });
    expect(allowedPresence("speaking", no)).toBe("present");
    expect(allowedPresence("absent", no)).toBe("absent");
    expect(allowedPresence("present", no)).toBe("present");
  });
  it("recognises only the three presences", () => {
    expect(isPresence("absent")).toBe(true);
    expect(isPresence("away")).toBe(false);
    expect(isPresence(3)).toBe(false);
  });
});
