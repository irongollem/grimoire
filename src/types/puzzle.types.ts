import type { AiProvenance } from "@/ai/provenance";
import type { Tables, TablesInsert } from "./database.generated.ts";

export const PUZZLE_TYPES = ["Logic", "Physical", "Arcane", "Social", "Environmental"] as const;
export type PuzzleType = typeof PUZZLE_TYPES[number];

export const PUZZLE_TYPE_BG: Record<PuzzleType, string> = {
  Logic:            "bg-puzzle-logic",
  Physical:         "bg-puzzle-physical",
  Arcane:           "bg-puzzle-arcane",
  Social:           "bg-puzzle-social",
  Environmental:    "bg-puzzle-environmental",
};

export const PUZZLE_DIFFICULTIES = ["Trivial", "Easy", "Medium", "Hard", "Deadly"] as const;
export type PuzzleDifficulty = typeof PUZZLE_DIFFICULTIES[number];

export const PUZZLE_DIFFICULTY_BG: Record<PuzzleDifficulty, string> = {
  Trivial:    "bg-puzzle-difficulty-trivial",
  Easy:       "bg-puzzle-difficulty-easy",
  Medium:     "bg-puzzle-difficulty-medium",
  Hard:       "bg-puzzle-difficulty-hard",
  Deadly:     "bg-puzzle-difficulty-deadly",
};

export const PUZZLE_SKILLS = [
  "Arcana",
  "History",
  "Insight",
  "Investigation",
  "Nature",
  "Perception",
  "Persuasion",
  "Religion",
  "Sleight of Hand",
  "Stealth",
  "Athletics",
  "Acrobatics",
  "Animal Handling",
  "Medicine",
  "Survival",
] as const;
export type PuzzleHint = {
  order: number;
  text: string;
};

export type PuzzleSkillCheck = {
  skill: string;
  dc: number;
};

/** The columns whose text or jsonb a check constraint or a documented shape narrows, on the DM's table and the library's alike. */
type PuzzleShapes = {
  puzzle_type: PuzzleType;
  difficulty: PuzzleDifficulty;
  hints: PuzzleHint[];
  skill_checks: PuzzleSkillCheck[];
  image_focal_point: { x: number; y: number } | null;
};
type PuzzleShapeKey = keyof PuzzleShapes;

/**
 * A puzzle, as `puzzle_rooms` holds it. Column notes:
 *
 * - `campaign_id`: campaign this puzzle belongs to; sharing it with players
 *   sets it.
 * - `audience`: who the puzzle is shown to: nobody, the party or the named
 *   characters (#1292 6c), so the DM can hand the riddle to the character
 *   standing in front of it. Players read it with `audience_members` empty.
 *   See `PuzzleRevealControl`.
 * - `shared_hints`: hint orders that have been revealed to players (e.g. [1, 2]).
 * - `read_aloud`: short spoken text the DM reads aloud when players enter the
 *   room.
 * - `location_id`, `dungeon_feature_id`: the place and feature that host this
 *   puzzle (DM-only; nulled in the player projection).
 * - `library_dungeon_feature_id`: the same anchor when it is a library feature
 *   (#1060); at most one of the two is set.
 */
export type PuzzleRoom = Omit<Tables<"puzzle_rooms">, PuzzleShapeKey | "ai_provenance" | "demo_source"> &
  PuzzleShapes & {
    ai_provenance?: AiProvenance | null;
  };

export type PuzzleInsert = Omit<
  TablesInsert<"puzzle_rooms">,
  "id" | "user_id" | "created_at" | "updated_at" | "demo_source" | PuzzleShapeKey | "ai_provenance"
> &
  Partial<PuzzleShapes> & {
    ai_provenance?: AiProvenance | null;
  };
export type PuzzleUpdate = Partial<PuzzleInsert>;

/** A Grimoire-authored puzzle (#1060), as `library_puzzles` holds it: the content columns of `PuzzleRoom`,
 *  none of the sharing state or anchors that belong to a puzzle in a campaign.
 *  Copied into the DM's own table on use. */
export type LibraryPuzzle = Omit<Tables<"library_puzzles">, PuzzleShapeKey> & PuzzleShapes;
