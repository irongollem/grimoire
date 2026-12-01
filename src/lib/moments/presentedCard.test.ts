import { describe, expect, it } from "vitest";
import { faceOfLocation, faceOfNpc, type NpcFace } from "./presentedCard";

function npc(over: Partial<NpcFace> = {}): NpcFace {
  return {
    name: "Mira Vance",
    race: "Human",
    occupation: "Ferrywoman",
    disguise_name: null,
    disguise_portrait_url: null,
    is_revealed: true,
    unmasked_at: null,
    portrait_url: "https://cdn.example.invalid/mira.webp",
    portrait_focal_point: { x: 0.5, y: 0.2 },
    disguise_portrait_focal_point: null,
    player_visible_fields: ["name", "portrait", "race", "occupation"],
    ...over,
  };
}

describe("faceOfNpc", () => {
  it("shows what the player's projection shares", () => {
    expect(faceOfNpc(npc())).toMatchObject({ name: "Mira Vance", line: "Human · Ferrywoman", portrait: "https://cdn.example.invalid/mira.webp" });
  });

  // Bug: a presented NPC whose name the DM kept back read as their real name on every phone.
  it("keeps back a name and a portrait the DM has not shared", () => {
    const face = faceOfNpc(npc({ player_visible_fields: ["race"] }));
    expect(face.name).toBe("???");
    expect(face.portrait).toBeNull();
    expect(face.focalPoint).toBeNull();
    expect(face.line).toBe("Human");
  });

  it("shows the cover while the NPC is disguised", () => {
    const face = faceOfNpc(npc({ is_revealed: false, disguise_name: "The Boatman", disguise_portrait_url: "https://cdn.example.invalid/boatman.webp" }));
    expect(face.name).toBe("The Boatman");
    expect(face.portrait).toBe("https://cdn.example.invalid/boatman.webp");
  });
});

describe("faceOfLocation", () => {
  const place = { name: "The Drowned Steps", image_url: null, location_type: "grounds" as const, is_description_shared: false, description: "<p>Secret</p>" };

  // Bug: a place's full description reached a phone the DM had not shared it with.
  it("shows the description only when the DM shares it", () => {
    expect(faceOfLocation(place).description).toBeNull();
    expect(faceOfLocation({ ...place, is_description_shared: true }).description).toBe("<p>Secret</p>");
  });
});
