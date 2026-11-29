import { describe, expect, it } from "vitest";
import { trimSelection } from "./pickSelection";

describe("trimSelection", () => {
  // Bug caught: the cantrip count dropped to 0 with a cantrip picked, its step vanished, and Confirm stayed
  // disabled on a pick the player could no longer see or clear.
  it("drops every pick when the level takes none", () => {
    expect([...trimSelection(new Set(["guidance"]), 0)]).toEqual([]);
  });

  it("keeps the earliest picks when the count falls below what is selected", () => {
    expect([...trimSelection(new Set(["a", "b", "c"]), 2)]).toEqual(["a", "b"]);
  });

  // Bug caught: a trim that also cut a selection still within the count, losing picks on every re-read.
  it("leaves a selection within the count as it is", () => {
    expect([...trimSelection(new Set(["a", "b"]), 2)]).toEqual(["a", "b"]);
    expect([...trimSelection(new Set(["a"]), 3)]).toEqual(["a"]);
  });
});
