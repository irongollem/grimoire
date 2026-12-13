import { describe, expect, it } from "vitest";
import { visibleFactionMates } from "./useFactions";

const mate = (id: string) => ({
  id,
  name: id,
  species_id: null,
  portrait_url: null,
  portrait_focal_point: null,
  ruleset: "2024" as const,
  campaign_id: "c1",
});

describe("visibleFactionMates", () => {
  // DUNGEON-GRIMOIRE-1M/1N/1P: a faction link to a benched character embeds as null under
  // party_members_select, and /play/factions crashed reading its id.
  it("drops a link whose character the reader may not see, keeping the rest in order", () => {
    const rows = [
      { id: "l1", party_member: mate("a") },
      { id: "l2", party_member: null },
      { id: "l3", party_member: mate("b") },
    ];
    expect(visibleFactionMates(rows).map((r) => r.party_member.id)).toEqual(["a", "b"]);
  });
});
