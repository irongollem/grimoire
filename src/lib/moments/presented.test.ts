import { describe, expect, it } from "vitest";
import { isSameThing, joinNames, presentationColumns, presentationOf, presentedAudienceLine } from "./presented";

const NONE = { presented_npc_id: null, presented_location_id: null, presented_document_id: null, presented_notice_board_id: null };

describe("presentationOf", () => {
  it("names the kind from whichever column is set, with the server's moment", () => {
    expect(presentationOf({ ...NONE, presented_document_id: "d1", presented_at: "2026-12-01T20:00:00Z" })).toEqual({
      kind: "handout",
      id: "d1",
      at: "2026-12-01T20:00:00Z",
    });
    expect(presentationOf({ ...NONE, presented_notice_board_id: "b1", presented_at: "t" })?.kind).toBe("noticeBoard");
  });

  // Bug: a column left over from before the server cleared its moment read as something on the table forever.
  it("is nothing without a moment, and nothing when no column is set", () => {
    expect(presentationOf({ ...NONE, presented_npc_id: "n1", presented_at: null })).toBeNull();
    expect(presentationOf({ ...NONE, presented_at: "t" })).toBeNull();
    expect(presentationOf(null)).toBeNull();
  });
});

describe("presentationColumns", () => {
  // Bug: writing the new column without clearing the old one trips the one-entry check, and presenting a place after a
  // person failed.
  it("sets one column and clears the other three", () => {
    expect(presentationColumns({ kind: "location", id: "l1" })).toEqual({ ...NONE, presented_location_id: "l1" });
  });
  it("clears all four to stop", () => {
    expect(presentationColumns(null)).toEqual(NONE);
  });
});

describe("isSameThing", () => {
  it("is the kind and the id, never the moment", () => {
    expect(isSameThing({ kind: "npc", id: "a" }, { kind: "npc", id: "a" })).toBe(true);
    expect(isSameThing({ kind: "npc", id: "a" }, { kind: "location", id: "a" })).toBe(false);
    expect(isSameThing(null, null)).toBe(false);
  });
});

describe("the audience line", () => {
  it("names who sees it and who has not met them", () => {
    expect(presentedAudienceLine("npc", "Mira", ["Nessa", "Orin"], ["Brakka"])).toBe("Nessa and Orin. Brakka has not met Mira.");
  });
  it("uses the plural for several who miss out, and never lists a crowd", () => {
    expect(presentedAudienceLine("npc", "Mira", ["Nessa"], ["Brakka", "Edda"])).toBe("Nessa. Brakka and Edda have not met Mira.");
    expect(joinNames(["a", "b", "c", "d"])).toBe("a, b and 2 more");
  });
  it("says the whole party when nobody lacks it", () => {
    expect(presentedAudienceLine("handout", "Map", ["Nessa", "Orin"], [])).toBe("The whole party.");
  });
});
