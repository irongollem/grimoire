import { describe, expect, it } from "vitest";
import { tableCardFor } from "./presentedTable";

const npcRow = {
  audience: "party",
  name: "Mira Vance",
  race: null,
  occupation: "Ferrywoman",
  disguise_name: null,
  disguise_portrait_url: null,
  is_revealed: true,
  unmasked_at: null,
  portrait_url: null,
  portrait_focal_point: null,
  disguise_portrait_focal_point: null,
  player_visible_fields: ["name", "occupation"],
};

describe("tableCardFor", () => {
  it("draws what the whole party may see", () => {
    expect(tableCardFor({ kind: "npc", row: npcRow })).toMatchObject({ kind: "npc", name: "Mira Vance", line: "Ferrywoman" });
  });

  // Bug: the TV is a room, so a person only some of the players have met was announced to all of them.
  it("draws nothing for a thing only some characters have, or none", () => {
    expect(tableCardFor({ kind: "npc", row: { ...npcRow, audience: "members" } })).toBeNull();
    expect(tableCardFor({ kind: "npc", row: { ...npcRow, audience: "nobody" } })).toBeNull();
    expect(tableCardFor({ kind: "handout", row: { audience: "members", title: "A letter" } })).toBeNull();
    expect(tableCardFor({ kind: "location", row: { audience: "members", name: "x", image_url: null, location_type: "grounds", is_description_shared: false, description: null } })).toBeNull();
  });

  it("holds the name back on the screen as it does on a phone", () => {
    expect(tableCardFor({ kind: "npc", row: { ...npcRow, player_visible_fields: ["occupation"] } })?.name).toBe("???");
  });

  it("draws a board only while it is shown to the party", () => {
    expect(tableCardFor({ kind: "noticeBoard", row: { is_revealed: false, name: "Board" } })).toBeNull();
    expect(tableCardFor({ kind: "noticeBoard", row: { is_revealed: true, name: "Board" } })?.name).toBe("Board");
  });
});
