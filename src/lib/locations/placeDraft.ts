/** The fields the place editor owns, shared by the writing card and its "Facts and links" half (#958). */
import type { Climate, Terrain } from "@/types/calendar.types";
import type { LocationType } from "@/types/location.types";

export interface PlaceDraft {
  name: string;
  locationType: LocationType;
  description: string;
  playerSummary: string;
  tags: string[];
  eraStart: number | null;
  eraEnd: number | null;
  audioTheme: string | null;
  climate: Climate | null;
  terrain: Terrain | null;
  nameCultureId: string | null;
  selectedParentId: string | null;
  imageUrl: string | null;
  npcOwnerId: string;
  relatedLocationIds: string[];
  campaignId: string | null;
}
