import { describe, expect, it } from "vitest";
import {
  describeAudienceChange,
  describeHiddenFromHolders,
  describeHandoutHolders,
  describeRevealed,
  describeWithheld,
} from "./handoutShareSummary";

describe("describeRevealed", () => {
  it("names the NPC fields and the alias they are seen under", () => {
    expect(
      describeRevealed({ type: "npc", id: "1", name: "Ser Vallis", fields: ["name"], seen_as: "The Almoner" }),
    ).toEqual({ name: "Ser Vallis", detail: "name (seen as The Almoner)" });
  });

  it("humanizes field names and omits the alias when there is none", () => {
    expect(
      describeRevealed({ type: "npc", id: "1", name: "Ser Vallis", fields: ["name", "known_for"], seen_as: null }).detail,
    ).toBe("name, known for");
  });

  it("an NPC with no revealed fields is simply discovered", () => {
    expect(describeRevealed({ type: "npc", id: "1", name: "Ser Vallis", fields: [], seen_as: null }).detail).toBe("discovered");
  });

  it("says a quest starts, or is merely shown", () => {
    expect(describeRevealed({ type: "quest", id: "q", name: "The Bounty", starts: true }).detail).toBe("the quest starts");
    expect(describeRevealed({ type: "quest", id: "q", name: "The Bounty", starts: false }).detail).toBe("the quest is shown");
  });

  it("says a monster is discovered, with its stat block when shown", () => {
    expect(describeRevealed({ type: "monster", id: "m", name: "Tithe Wraith", stats: false }).detail).toBe("discovered");
    expect(describeRevealed({ type: "monster", id: "m", name: "Tithe Wraith", stats: true }).detail).toBe(
      "discovered, with its stat block",
    );
  });

  it("says a location is discovered, with its description when shown", () => {
    expect(describeRevealed({ type: "location", id: "l", name: "Gaol", description: true }).detail).toBe(
      "discovered, with its description",
    );
  });
});

describe("describeWithheld", () => {
  it("explains each reason in plain words", () => {
    expect(describeWithheld({ type: "npc", id: "1", name: "Ser Vallis", reason: "not_revealed" }).detail).toBe("set not to reveal");
    expect(describeWithheld({ type: "item", id: "2", name: "Ring", reason: "found_only" }).detail).toBe(
      "shown once the party has it",
    );
    expect(describeWithheld({ type: "npc", id: "3", reason: "outside_campaign" })).toEqual({
      name: "A linked npc",
      detail: "from another campaign",
    });
  });
});

describe("describeRevealed deity and faction", () => {
  it("says a deity or faction is shared, with the name the SQL returned", () => {
    expect(describeRevealed({ type: "deity", id: "d1", name: "Ilmater" })).toEqual({ name: "Ilmater", detail: "shared" });
    expect(describeRevealed({ type: "faction", id: "f1", name: "The Hand" })).toEqual({ name: "The Hand", detail: "shared" });
  });
});

describe("describeHandoutHolders", () => {
  const party = [
    { id: "p1", name: "Mira" },
    { id: "p2", name: "Tor" },
    { id: "p3", name: "Ash" },
  ];

  // Bug caught: a party audience names no one in audience_members, so reading the list said "0 of 3".
  it("says the whole party for a party audience, whatever the list holds", () => {
    expect(describeHandoutHolders({ audience: "party", audience_members: [] }, party)).toBe("the whole party");
  });

  it("names one or two members and counts more", () => {
    expect(describeHandoutHolders({ audience: "members", audience_members: ["p1"] }, party)).toBe("Mira");
    expect(describeHandoutHolders({ audience: "members", audience_members: ["p1", "p2"] }, party)).toBe("Mira and Tor");
    expect(describeHandoutHolders({ audience: "members", audience_members: ["p1", "p2", "p3"] }, party)).toBe("Mira, Tor and Ash");
  });

  // Bug caught: with the party still loading a members handout read "1 of 0".
  it("never counts against an empty party", () => {
    expect(describeHandoutHolders({ audience: "members", audience_members: ["p1"] }, [])).toBe("1 player");
    expect(describeHandoutHolders({ audience: "members", audience_members: ["p1", "p2"] }, [])).toBe("2 players");
  });

  it("counts holders the party cannot name", () => {
    expect(describeHandoutHolders({ audience: "members", audience_members: ["p1", "gone"] }, party)).toBe("2 of 3");
  });

  // Bug caught: a one-person party read "the whole party" where the person's name used to show.
  it("names the person when the party is one", () => {
    expect(describeHandoutHolders({ audience: "party", audience_members: [] }, [party[0]])).toBe("Mira");
  });
});

describe("describeAudienceChange", () => {
  it("says who is new and who already has it", () => {
    expect(describeAudienceChange({ added: ["Bramble"], kept: ["Pip", "Wren"], removed: [] })).toBe(
      "Bramble is new; Pip and Wren already have it.",
    );
  });

  it("agrees in number", () => {
    expect(describeAudienceChange({ added: ["Pip", "Wren"], kept: ["Bramble"], removed: [] })).toBe(
      "Pip and Wren are new; Bramble already has it.",
    );
  });

  it("names who loses it", () => {
    expect(describeAudienceChange({ added: [], kept: ["Pip"], removed: ["Tolly"] })).toBe(
      "Pip already has it; Tolly will no longer have it.",
    );
  });

  it("is empty when nothing is ticked", () => {
    expect(describeAudienceChange({ added: [], kept: [], removed: [] })).toBe("");
  });
});

describe("describeHiddenFromHolders", () => {
  it("names one or two entries and counts past that", () => {
    expect(describeHiddenFromHolders(["The Bell-Mother"])).toBe("The Bell-Mother is linked but hidden from them.");
    expect(describeHiddenFromHolders(["Ser Vallis", "The Bounty"])).toBe(
      "Ser Vallis and The Bounty are linked but hidden from them.",
    );
    expect(describeHiddenFromHolders(["A", "B", "C"])).toBe("3 linked entries are hidden from them.");
  });

  it("says nothing when nothing is hidden", () => {
    expect(describeHiddenFromHolders([])).toBe("");
  });
});
