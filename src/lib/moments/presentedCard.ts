import { getNpcDisplayFocalPoint, getNpcDisplayName, getNpcDisplayPortrait } from "@/lib/npcDisplay";
import { LOCATION_TYPE_LABELS, type Location } from "@/types/location.types";
import type { PlayerNpc } from "@/types/npc.types";

/**
 * What a presented person or place shows (#1299): the name, one line of what they are, a picture and, for a place the
 * DM shares it for, its description. Built from the player's own projection, so it holds only what that player may
 * know: a name the DM keeps back reads "???", a portrait they keep back is not drawn. The player's phone and the
 * Table screen both build their card here, so the two cannot disagree about what a person shows.
 */
export interface PresentedFace {
  name: string;
  /** One line under the name: what the person is, what kind of place. */
  line: string | null;
  portrait: string | null;
  focalPoint: { x: number; y: number } | null;
  /** A place's description, only when the DM shares it. Rich text. */
  description: string | null;
}

export type NpcFace = Pick<
  PlayerNpc,
  | "name"
  | "race"
  | "occupation"
  | "disguise_name"
  | "disguise_portrait_url"
  | "is_revealed"
  | "unmasked_at"
  | "portrait_url"
  | "portrait_focal_point"
  | "disguise_portrait_focal_point"
  | "player_visible_fields"
>;

export type LocationFace = Pick<Location, "name" | "image_url" | "location_type" | "is_description_shared" | "description">;

export function faceOfNpc(npc: NpcFace): PresentedFace {
  const shows = (field: string) => npc.player_visible_fields.includes(field);
  const line = [shows("race") ? npc.race : null, shows("occupation") ? npc.occupation : null].filter((p): p is string => !!p).join(" · ");
  return {
    name: shows("name") ? (getNpcDisplayName(npc) ?? "???") : "???",
    line: line || null,
    portrait: shows("portrait") ? getNpcDisplayPortrait(npc) : null,
    focalPoint: shows("portrait") ? (getNpcDisplayFocalPoint(npc) ?? null) : null,
    description: null,
  };
}

export function faceOfLocation(place: LocationFace): PresentedFace {
  return {
    name: place.name,
    line: LOCATION_TYPE_LABELS[place.location_type],
    portrait: place.image_url,
    focalPoint: null,
    description: place.is_description_shared ? place.description : null,
  };
}
