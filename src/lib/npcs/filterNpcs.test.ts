import { describe, expect, it } from "vitest";
import { connectedNpcIds, filterNpcs, type NpcFilterCriteria } from "./filterNpcs";
import type { NpcListRow } from "@/types/npc.types";

const row = (id: string, fields: Partial<NpcListRow>) =>
  ({
    id,
    name: id,
    disguise_name: null,
    race: null,
    occupation: null,
    location_id: null,
    status: "alive",
    relationship: "friendly",
    tags: [],
    ...fields,
  }) as NpcListRow;

const roster = [
  row("a", { name: "Aldric", race: "Dwarf", occupation: "Smith", tags: ["forge"], location_id: "town" }),
  row("b", { name: "Bryn", race: "Elf", status: "dead", relationship: "hostile", disguise_name: "The Pilgrim" }),
  row("c", { name: "Cora", occupation: "Mayor", relationship: "hostile", location_id: "mill" }),
];
const places = new Map([["town", "Brightwater"], ["mill", "Old Mill"]]);

function kept(criteria: Partial<NpcFilterCriteria>) {
  const none: NpcFilterCriteria = { search: "", status: "all", relationship: "all", locationIds: null, connectedIds: null };
  return filterNpcs(roster, { ...none, ...criteria }, places).map((n) => n.id);
}

describe("filterNpcs", () => {
  // Bug: a searched field (the place's name most easily) is left out of one copy of the search.
  it.each([
    ["pilgrim", ["b"]],
    ["dwarf", ["a"]],
    ["mayor", ["c"]],
    ["forge", ["a"]],
    ["old mill", ["c"]],
    ["  ALDRIC ", ["a"]],
    ["zzz", []],
  ])("searches name, disguise, race, occupation, tag and place: %s", (search, ids) => {
    expect(kept({ search })).toEqual(ids);
  });

  // Bug: one filter replaces another instead of narrowing it.
  it("narrows by status and relationship together", () => {
    expect(kept({ relationship: "hostile" })).toEqual(["b", "c"]);
    expect(kept({ status: "alive", relationship: "hostile" })).toEqual(["c"]);
  });

  // Bug: an NPC with no place passes a place filter, or an empty set of ties lets everyone through.
  it("keeps only NPCs inside the picked places, and only the tied ones", () => {
    expect(kept({ locationIds: new Set(["region", "town"]) })).toEqual(["a"]);
    expect(kept({ connectedIds: new Set() })).toEqual([]);
  });
});

describe("connectedNpcIds", () => {
  // Bug: a tie written from the character's end is missed, or another character's counts.
  it("reads a tie from either end, for the picked character only", () => {
    const ids = connectedNpcIds(
      [
        { from_kind: "npc", from_id: "a", to_kind: "party_member", to_id: "pc1" },
        { from_kind: "party_member", from_id: "pc1", to_kind: "npc", to_id: "c" },
        { from_kind: "npc", from_id: "b", to_kind: "party_member", to_id: "pc2" },
      ],
      "pc1",
    );
    expect([...ids]).toEqual(["a", "c"]);
  });
});
