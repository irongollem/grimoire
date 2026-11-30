import { describe, expect, it } from "vitest";
import { audienceFromMembers, audienceIncludes, audienceOf, audienceReachesPlayers, audienceWithMember } from "./audience";

describe("audienceOf", () => {
  // Bug caught: an unreadable or half-written pair read as shared; it must fail closed to nobody.
  it("reads anything unreadable as nobody", () => {
    expect(audienceOf(null)).toEqual({ audience: "nobody", audience_members: [] });
    expect(audienceOf({ audience: "members", audience_members: [] })).toEqual({ audience: "nobody", audience_members: [] });
    expect(audienceOf({ audience: "bogus", audience_members: ["a"] })).toEqual({ audience: "nobody", audience_members: [] });
  });
  it("keeps the named members and drops a list under 'party'", () => {
    expect(audienceOf({ audience: "members", audience_members: ["a", 3, "b"] })).toEqual({ audience: "members", audience_members: ["a", "b"] });
    expect(audienceOf({ audience: "party", audience_members: ["a"] })).toEqual({ audience: "party", audience_members: [] });
  });
});

describe("audienceIncludes", () => {
  // Bug caught: 'party' tested against its (empty) member list, hiding the row from everyone.
  it("admits every character into the party, only the named into members, nobody into nobody", () => {
    expect(audienceIncludes({ audience: "party", audience_members: [] }, "a")).toBe(true);
    expect(audienceIncludes({ audience: "members", audience_members: ["a"] }, "a")).toBe(true);
    expect(audienceIncludes({ audience: "members", audience_members: ["a"] }, "b")).toBe(false);
    expect(audienceIncludes({ audience: "nobody", audience_members: [] }, "a")).toBe(false);
  });
});

describe("audienceReachesPlayers", () => {
  it("is true for the party even though it names no one", () => {
    expect(audienceReachesPlayers({ audience: "party", audience_members: [] })).toBe(true);
    expect(audienceReachesPlayers({ audience: "nobody", audience_members: [] })).toBe(false);
  });
});

describe("audienceFromMembers", () => {
  it("never makes the party out of a list", () => {
    expect(audienceFromMembers([])).toEqual({ audience: "nobody", audience_members: [] });
    expect(audienceFromMembers(["a", "b", "c"]).audience).toBe("members");
  });
});

describe("audienceWithMember", () => {
  // Bug caught: adding a character to the party turned it into a list; or a repeat add wrote again.
  it("adds to members, leaves the party and a present member alone", () => {
    expect(audienceWithMember({ audience: "nobody", audience_members: [] }, "a")).toEqual({ audience: "members", audience_members: ["a"] });
    expect(audienceWithMember({ audience: "members", audience_members: ["a"] }, "b")).toEqual({ audience: "members", audience_members: ["a", "b"] });
    expect(audienceWithMember({ audience: "members", audience_members: ["a"] }, "a")).toBeNull();
    expect(audienceWithMember({ audience: "party", audience_members: [] }, "a")).toBeNull();
  });
});
