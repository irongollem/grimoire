import type { AiProvenance } from "@/ai/provenance";
import type { Audience } from "@/types/audience.types";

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
export interface PuzzleHint {
  order: number;
  text: string;
}

export interface PuzzleSkillCheck {
  skill: string;
  dc: number;
}

export interface PuzzleRoom {
  id: string;
  user_id: string;
  name: string;
  puzzle_type: PuzzleType;
  difficulty: PuzzleDifficulty;
  description: string | null;
  solution: string | null;
  hints: PuzzleHint[];
  skill_checks: PuzzleSkillCheck[];
  success_outcome: string | null;
  failure_consequence: string | null;
  image_url: string | null;
  image_focal_point: { x: number; y: number } | null;
  tags: string[];
  notes: string | null;
  /** Campaign this puzzle belongs to; sharing it with players sets it. */
  campaign_id: string | null;
  /**
   * Who the puzzle is shown to: nobody, the party or the named characters (#1292 6c), so the DM can hand the
   * riddle to the character standing in front of it. Players read it with `audience_members` empty. See
   * `PuzzleRevealControl`.
   */
  audience: Audience;
  audience_members: string[];
  /** Hint orders that have been revealed to players (e.g. [1, 2]) */
  shared_hints: number[];
  /** Short spoken text the DM reads aloud when players enter the room */
  read_aloud: string | null;
  /** Location that hosts this puzzle (DM-only; nulled in the player projection) */
  location_id: string | null;
  /** Dungeon feature that hosts this puzzle (DM-only; nulled in the player projection) */
  dungeon_feature_id: string | null;
  /** The same anchor when it is a library feature (#1060); at most one of the two is set. */
  library_dungeon_feature_id: string | null;
  ai_provenance?: AiProvenance | null;
  created_at: string;
  updated_at: string;
}

export type PuzzleInsert = Omit<PuzzleRoom, "id" | "user_id" | "created_at" | "updated_at">;
export type PuzzleUpdate = Partial<PuzzleInsert>;

/** A Grimoire-authored puzzle (#1060): the content columns of `PuzzleRoom`,
 *  none of the sharing state or anchors that belong to a puzzle in a campaign.
 *  Copied into the DM's own table on use. */
export interface LibraryPuzzle {
  id: string;
  name: string;
  puzzle_type: PuzzleType;
  difficulty: PuzzleDifficulty;
  description: string | null;
  read_aloud: string | null;
  solution: string | null;
  hints: PuzzleHint[];
  skill_checks: PuzzleSkillCheck[];
  success_outcome: string | null;
  failure_consequence: string | null;
  tags: string[];
  notes: string | null;
  image_url: string | null;
  image_focal_point: { x: number; y: number } | null;
  source: string;
  created_at: string;
  updated_at: string;
}
