import { describe, expect, it } from "vitest";
import { fillSeats, seatMap, type SeatMember } from "./seatChoices";

const free = { aiSpeaks: false, dmManaged: false, owned: false, claimed: false };
const owned = { ...free, owned: true };
const m = (id: string, consent = free): SeatMember => ({ id, consent });

describe("fillSeats", () => {
  // Bug caught: the player's pick overwritten by the last sitting's seat when the page fills in the rest.
  it("leaves a seat already chosen alone", () => {
    expect(fillSeats({ a: "absent" }, [m("a")], { a: "speaking" })).toEqual({ a: "absent" });
  });
  // Bug caught: every sitting starting from the default instead of from how the last one was seated.
  it("starts a member without a seat from their last sitting's", () => {
    expect(fillSeats({}, [m("a")], { a: "absent" })).toEqual({ a: "absent" });
  });
  // Bug caught: a member who never sat before left without a seat (so never sent), or defaulted to absent.
  it("starts a member with no history from the default, speaking where allowed and there where not", () => {
    expect(fillSeats({}, [m("a"), m("b", owned)], {})).toEqual({ a: "speaking", b: "present" });
  });
  // Bug caught: a last sitting's speaking seat carried over after the player withdrew their consent.
  it("clips a remembered speaking seat to what is allowed now", () => {
    expect(fillSeats({}, [m("b", owned)], { b: "speaking" })).toEqual({ b: "present" });
  });
});

describe("seatMap", () => {
  // Bug caught: a presence the page does not know taken as a seat.
  it("keeps only the three presences", () => {
    expect(seatMap([{ party_member_id: "a", presence: "absent" }, { party_member_id: "b", presence: "asleep" }])).toEqual({ a: "absent" });
  });
});
