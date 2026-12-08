import { describe, expect, it, vi } from "vitest";
import { arriveParty } from "./arrival";

function party(over: Partial<Record<"setPlace" | "revealRoom" | "seatParty", () => Promise<void>>> = {}) {
  return {
    setPlace: vi.fn(over.setPlace ?? (async () => {})),
    revealRoom: vi.fn(over.revealRoom ?? (async () => {})),
    seatParty: vi.fn(over.seatParty ?? (async () => {})),
  };
}

describe("arriveParty", () => {
  it("does nothing more when the campaign's place cannot be written", async () => {
    // Bug caught: revealing and seating the party at a place the campaign never moved them to.
    vi.spyOn(console, "error").mockImplementation(() => {});
    const io = party({ setPlace: async () => { throw new Error("denied"); } });
    expect(await arriveParty(io, "c", "p", ["m"])).toBe(false);
    expect(io.revealRoom).not.toHaveBeenCalled();
    expect(io.seatParty).not.toHaveBeenCalled();
  });

  it("keeps the move and still seats the party when the reveal fails", async () => {
    // Bug caught: a failed reveal undoing the move or skipping the writes after it.
    vi.spyOn(console, "error").mockImplementation(() => {});
    const io = party({ revealRoom: async () => { throw new Error("rpc"); } });
    expect(await arriveParty(io, "c", "p", ["m1", "m2"])).toBe(true);
    expect(io.seatParty).toHaveBeenCalledWith("c", "p", ["m1", "m2"]);
  });
});
