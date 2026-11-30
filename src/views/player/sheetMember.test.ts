import { describe, expect, it } from "vitest";
import type { PartyMember } from "@/types/party.types";
import { sheetMember } from "./sheetMember";

const tansy = { id: "pm-1", name: "Tansy" } as PartyMember;

describe("sheetMember", () => {
  it("waits for the party when a character is named", () => {
    // Bug caught: a DM sitting down at the AI table saw "No character linked" and Create Character while the party loaded.
    expect(sheetMember("pm-1", undefined, true).state).toBe("loading");
  });

  it("shows the named character once the party is there", () => {
    expect(sheetMember("pm-1", [tansy], false)).toEqual({ state: "member", member: tansy });
  });

  it("has no character when none is named, or the named one is not in the party", () => {
    expect(sheetMember(null, [tansy], false).state).toBe("none");
    expect(sheetMember("pm-9", [tansy], false).state).toBe("none");
  });
});
