import type { Scene } from "@/lib/bookNook/scene";
import type { Tables, TablesInsert } from "./database.generated.ts";

/** What the Table screen shows while no fight runs (`campaigns.table_shows`). */
export type TableShows = "map" | "picture";

/**
 * A Book Nook: a layered painting moved a little by code (#1142). `still_url`
 * is the first frame, every cut-out in place, written to the place's picture;
 * `rev` is bumped by every save, so a stale tab's save matches no row.
 */
export type BookNook = Omit<Tables<"book_nooks">, "scene"> & { scene: Scene };

/** The campaign is stated by the caller where the row is inserted. */
export type BookNookInsert = Omit<
  TablesInsert<"book_nooks">,
  "id" | "user_id" | "campaign_id" | "rev" | "created_at" | "updated_at" | "scene"
> & { scene: Scene };

export type BookNookUpdate = Partial<Pick<BookNookInsert, "title" | "scene" | "still_url">>;

export type NookPartGroup = "fire" | "cloth" | "creatures" | "air" | "frames";

export interface CutoutPreset {
  hold?: "stands" | "hangs" | "floats";
  motion?: "Flame" | "Cloth" | "Hanging" | "Wagging" | "Floating" | "Wandering";
}

/** How a frame meets a screen of another shape: `slice` keeps its ornaments and stretches the plain bands, `cover` scales evenly and crops. */
export type FrameFit = "slice" | "cover";

export interface FramePreset {
  shape: "tall" | "wide";
  fit?: FrameFit;
}

type LibraryNookPartBase = Omit<Tables<"library_nook_parts">, "group_key" | "kind" | "preset"> & {
  group_key: NookPartGroup;
};

export type LibraryNookPart =
  | (LibraryNookPartBase & { kind: "cutout"; preset: CutoutPreset })
  | (LibraryNookPartBase & { kind: "frame"; preset: FramePreset });
