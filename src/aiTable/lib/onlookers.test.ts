import { describe, expect, it } from "vitest";
import { onlookerTokens, seatBeside, seatOnlookers } from "./onlookers";
import type { CellKey } from "@/types/dungeonMap.types";
import type { SceneNpc } from "@/aiTable/composables/useTableScene";

const room: CellKey[] = ["2,1", "3,1", "2,2", "3,2"];
const party = { position: { x: 2, y: 1 }, footprint: 1, size: "medium" as const };

describe("seatOnlookers", () => {
  // Bug caught: an NPC drawn on top of the played character's square.
  it("never seats anyone on a square the party holds", () => {
    const seated = seatOnlookers({ ids: ["floss"], roomCells: room, standing: [party] });
    expect(seated).toEqual({ floss: { x: 3, y: 1 } });
  });

  // Bug caught: a Large party member's whole footprint not counted, so an NPC stands inside them.
  it("counts every square of a larger token as held", () => {
    const large = { position: { x: 2, y: 1 }, footprint: 2, size: "large" as const };
    expect(seatOnlookers({ ids: ["floss"], roomCells: room, standing: [large] })).toEqual({});
  });

  // Bug caught: positions that depend on the order the NPC rows arrive in, so people swap squares on each refetch.
  it("seats by id, not by arrival order", () => {
    const a = seatOnlookers({ ids: ["b", "a"], roomCells: room, standing: [] });
    const b = seatOnlookers({ ids: ["a", "b"], roomCells: room, standing: [] });
    expect(a).toEqual(b);
    expect(a.a).toEqual({ x: 2, y: 1 });
  });

  // Bug caught: more people than squares throwing, or two sharing a square.
  it("leaves out whoever the room has no square for", () => {
    const seated = seatOnlookers({ ids: ["a", "b", "c"], roomCells: ["0,0", "1,0"], standing: [] });
    expect(Object.keys(seated)).toEqual(["a", "b"]);
  });
});

describe("seatBeside", () => {
  const standing = [{ position: { x: 5, y: 5 }, footprint: 1, size: "medium" as const }];
  const bounds = { across: 10, down: 10 };

  // Bug caught: a character at a place with its own map and no traced room got no token (Floss, talking in the
  // Conservatory), or stood on the party's own square.
  it("seats them on the squares next to the party, never on it", () => {
    const seated = seatBeside({ ids: ["floss", "bram"], standing, bounds });
    expect(seated).toEqual({ bram: { x: 4, y: 4 }, floss: { x: 5, y: 4 } });
  });

  // Bug caught: nobody drawn when the party has no token on the map yet.
  it("still seats them with no party token, from the top-left", () => {
    expect(seatBeside({ ids: ["b", "a"], standing: [], bounds })).toEqual({ a: { x: 0, y: 0 }, b: { x: 1, y: 0 } });
  });

  // Bug caught: squares outside the map's frame, so a token is drawn off the picture.
  it("stays inside the map", () => {
    const seated = seatBeside({ ids: ["a", "b", "c"], standing: [], bounds: { across: 2, down: 1 } });
    expect(Object.keys(seated)).toEqual(["a", "b"]);
  });

  // Bug caught: people swapping squares on each refetch because order followed the rows' arrival.
  it("is stable for the same people in any order", () => {
    const a = seatBeside({ ids: ["x", "y", "z"], standing, bounds });
    const b = seatBeside({ ids: ["z", "x", "y"], standing, bounds });
    expect(b).toEqual(a);
  });

  // Bug caught: a character drawn inside a wall or a pillar the map marks solid.
  it("skips a solid square next to the party", () => {
    const seated = seatBeside({ ids: ["floss"], standing, bounds, solid: ["4,4"] });
    expect(seated).toEqual({ floss: { x: 5, y: 4 } });
  });

  // Bug caught: a Large party token's other squares counted free, so someone stands inside them.
  it("counts every square of a larger party token as held", () => {
    const large = [{ position: { x: 0, y: 0 }, footprint: 2, size: "large" as const }];
    const seated = seatBeside({ ids: ["a"], standing: large, bounds: { across: 3, down: 2 } });
    expect(seated).toEqual({ a: { x: 2, y: 0 } });
  });
});

describe("onlookerTokens", () => {
  const npc = (over: Partial<SceneNpc>): SceneNpc => ({
    id: "n1",
    name: "Duchess Vael",
    portrait_url: "true.webp",
    portrait_focal_point: null,
    disguise_name: "Mara",
    disguise_portrait_url: "mask.webp",
    disguise_portrait_focal_point: null,
    is_revealed: false,
    unmasked_at: null,
    ...over,
  });

  // Bug caught: the token giving away the true name or face of a disguised character.
  it("draws a disguised character as the disguise", () => {
    const [t] = onlookerTokens([npc({})], { n1: { x: 1, y: 1 } });
    expect(t.name).toBe("Mara");
    expect(t.portrait_url).toBe("mask.webp");
  });

  // Bug caught: an NPC with no square drawn at the map's corner.
  it("draws no token for someone with no square", () => {
    expect(onlookerTokens([npc({})], {})).toEqual([]);
  });

  // Bug caught: the id of an NPC token colliding with a party token's `p-` id, so a move is read as a party move.
  it("keeps NPC tokens apart from the party's by id and carries no party member", () => {
    const [t] = onlookerTokens([npc({})], { n1: { x: 1, y: 1 } });
    expect(t.instance_id).toBe("n-n1");
    expect(t.party_member_id).toBeUndefined();
  });
});
