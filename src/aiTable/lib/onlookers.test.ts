import { describe, expect, it } from "vitest";
import { onlookerTokens, seatOnlookers } from "./onlookers";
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
