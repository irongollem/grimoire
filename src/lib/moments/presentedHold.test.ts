import { describe, expect, it } from "vitest";
import { isHeldOpen, nextHeld, type Held } from "./presentedHold";
import type { PresentationRef } from "./presented";

const mira: PresentationRef = { kind: "npc", id: "mira", at: "t1" };
const ready = (thing: string) => ({ state: "ready" as const, thing });
const heldMira: Held<string> = { ref: mira, thing: "Mira", ended: false };

describe("nextHeld", () => {
  it("holds what resolves", () => {
    expect(nextHeld(null, mira, ready("Mira"))).toEqual(heldMira);
  });

  // Bug: the card vanished from a phone the moment the DM pressed Stop, mid-read.
  it("keeps the card when the DM stops, and says the DM has moved on", () => {
    expect(nextHeld(heldMira, null, { state: "missing" })).toEqual({ ...heldMira, ended: true });
  });

  // Bug: a reload after the DM had stopped showed a card the player never saw.
  it("holds nothing when the presentation ended before this device saw it", () => {
    expect(nextHeld(null, null, { state: "missing" })).toBeNull();
  });

  it("replaces what is held with a different thing, and with the same thing presented again", () => {
    const orin: PresentationRef = { kind: "npc", id: "orin", at: "t2" };
    expect(nextHeld(heldMira, orin, ready("Orin"))?.thing).toBe("Orin");
    const again = nextHeld(heldMira, { ...mira, at: "t3" }, ready("Mira"));
    expect(again?.ref.at).toBe("t3");
    expect(again?.ended).toBe(false);
  });

  // Bug: a player who was never given the thing saw an empty card, or the name of someone they had not met.
  it("shows nothing for a live presentation the player cannot resolve", () => {
    expect(nextHeld(null, mira, { state: "missing" })).toBeNull();
    expect(nextHeld(heldMira, mira, { state: "missing" })).toBeNull();
  });

  it("ends the held card when the DM moves to something this player does not have", () => {
    const secret: PresentationRef = { kind: "npc", id: "secret", at: "t2" };
    expect(nextHeld(heldMira, secret, { state: "missing" })).toEqual({ ...heldMira, ended: true });
  });

  // Bug: a refetch while the card is up (a ring) blanked it for a moment.
  it("leaves the card alone while the next read is still pending", () => {
    expect(nextHeld(heldMira, mira, { state: "pending" })).toBe(heldMira);
    expect(nextHeld(null, mira, { state: "pending" })).toBeNull();
  });
});

describe("isHeldOpen", () => {
  it("is closed for the presentation this device closed, open for any other moment", () => {
    expect(isHeldOpen(heldMira, "t1")).toBe(false);
    expect(isHeldOpen(heldMira, "t0")).toBe(true);
    expect(isHeldOpen(heldMira, null)).toBe(true);
    expect(isHeldOpen(null, null)).toBe(false);
  });
});
