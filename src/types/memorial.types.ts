import type { Tables } from "./database.generated.ts";

/** Hall of the Fallen (#982): mirrors `character_memorials` / `memorial_mourners`. */
export type MemorialKind = "fallen" | "retired";

/**
 * A `character_memorials` row. `restored_at` is NULL while the character is on the wall; `account` is HTML written
 * by the DM, `last_words` HTML written by the owner.
 */
export type CharacterMemorial = Omit<Tables<"character_memorials">, "kind" | "portrait_focal_point"> & {
  kind: MemorialKind;
  portrait_focal_point: { x: number; y: number } | null;
};

export type MemorialMourner = Tables<"memorial_mourners">;
