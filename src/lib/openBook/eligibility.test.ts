import { describe, expect, it } from "vitest";
import { isInBook, isPartyAudience, npcBookBlock, npcEligible, npcSharingPlaceIds, wholeParty } from "./eligibility";

describe("wholeParty", () => {
  it("is false for an empty party, whatever the entry holds", () => {
    expect(wholeParty(["a"], [])).toBe(false);
    expect(wholeParty(null, [])).toBe(false);
  });
  it("is false when the entry is visible to nobody", () => {
    expect(wholeParty(null, ["a"])).toBe(false);
    expect(wholeParty(undefined, ["a"])).toBe(false);
    expect(wholeParty([], ["a"])).toBe(false);
  });
  it("needs every member, and allows extras", () => {
    expect(wholeParty(["a"], ["a", "b"])).toBe(false);
    expect(wholeParty(["a", "b"], ["a", "b"])).toBe(true);
    expect(wholeParty(["b", "a", "gone"], ["a", "b"])).toBe(true);
  });
});

describe("isPartyAudience", () => {
  it("is the stored party and nothing else: a list naming every character is members, not the party", () => {
    expect(isPartyAudience("party")).toBe(true);
    expect(isPartyAudience("members")).toBe(false);
    expect(isPartyAudience("nobody")).toBe(false);
  });
});

describe("isInBook", () => {
  it("never takes an ineligible entry", () => {
    expect(isInBook(false, true, true)).toBe(false);
  });
  it("lets the DM's choice beat the default", () => {
    expect(isInBook(true, false, true)).toBe(false);
    expect(isInBook(true, true, false)).toBe(true);
  });
  it("falls back to the default without a choice", () => {
    expect(isInBook(true, undefined, true)).toBe(true);
    expect(isInBook(true, undefined, false)).toBe(false);
  });
});

describe("npc rule", () => {
  const places = [
    { id: "open", audience: "party" as const, is_npcs_shared: true },
    { id: "open-private-folk", audience: "party" as const, is_npcs_shared: false },
    { id: "half", audience: "members" as const, is_npcs_shared: true },
    // Names both characters of the party, but is a list, not the party: the book does not take it.
    { id: "names-everyone", audience: "members" as const, is_npcs_shared: true },
  ];
  const shared = npcSharingPlaceIds(places);
  const npc = (over: Partial<Parameters<typeof npcEligible>[0]>) => ({
    audience: "nobody" as "nobody" | "party" | "members",
    player_visible_fields: ["name"],
    location_id: null as string | null,
    ...over,
  });

  it("collects only places that are whole-party visible and share their residents", () => {
    expect([...shared]).toEqual(["open"]);
  });
  it("needs the name shared, even when the whole party sees the NPC", () => {
    const hidden = npc({ audience: "party", player_visible_fields: ["portrait"] });
    expect(npcBookBlock(hidden, shared)).toBe("name");
    expect(npcEligible(hidden, shared)).toBe(false);
  });
  it("takes an NPC the whole party sees", () => {
    expect(npcEligible(npc({ audience: "party" }), shared)).toBe(true);
  });
  it("takes an NPC living in a place that shares its residents, with nobody told directly", () => {
    expect(npcEligible(npc({ location_id: "open" }), shared)).toBe(true);
  });
  it("does not take an NPC from a place that hides its residents or is only half visible", () => {
    expect(npcBookBlock(npc({ location_id: "open-private-folk" }), shared)).toBe("party");
    expect(npcBookBlock(npc({ location_id: "half" }), shared)).toBe("party");
    expect(npcBookBlock(npc({ location_id: "gone" }), shared)).toBe("party");
    expect(npcBookBlock(npc({ location_id: "names-everyone" }), shared)).toBe("party");
    expect(npcBookBlock(npc({ audience: "members" }), shared)).toBe("party");
  });
  it("does not depend on who is in the party today: 'party' is the stored value, as the database reads it", () => {
    expect(npcEligible(npc({ audience: "party" }), new Set())).toBe(true);
    expect(npcBookBlock(npc({ location_id: "open" }), new Set(["open"]))).toBeNull();
    expect(npcBookBlock(npc({ audience: "members" }), new Set())).toBe("party");
  });
});
