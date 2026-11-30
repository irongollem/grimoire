import type { AppliedCondition } from "./condition.types.ts";
import type { MonsterSize, MonsterStatBlock } from "./monster.types.ts";
import { Constants, type Enums, type Tables, type TablesInsert } from "./database.generated.ts";

export type CompanionType = Enums<"companion_type">;
export type CompanionSourceType = Enums<"companion_source_type">;

export const COMPANION_TYPES: CompanionType[] = [...Constants.public.Enums.companion_type];

export const COMPANION_TYPE_LABELS: Record<CompanionType, string> = {
  familiar:         "Familiar",
  animal_companion: "Animal Companion",
  mount:            "Mount",
  ally:             "Ally",
  sidekick:         "Sidekick",
  pet:              "Pet",
};

export const COMPANION_TYPE_COLORS: Record<CompanionType, string> = {
  familiar:         "#7c3aed",
  animal_companion: "#059669",
  mount:            "#b45309",
  ally:             "#2563eb",
  sidekick:         "#db2777",
  pet:              "#0d9488",
};

/**
 * A companion, as `companions` holds it. Column notes:
 *
 * - `source_monster_id`: text, supports both SRD slugs and custom UUID ids.
 * - `combat_ready`: false means elsewhere (another room, stabled, dismissed):
 *   it skips new encounters. Toggleable by DM and owning player (#569).
 * - `size`: the companion's creature size; sets its token's footprint on the
 *   battle map (#1125).
 */
export type Companion = Omit<
  Tables<"companions">,
  "conditions" | "stat_block" | "size" | "portrait_focal_point"
> & {
  conditions: AppliedCondition[];
  stat_block: MonsterStatBlock | null;
  size: MonsterSize;
  portrait_focal_point?: { x: number; y: number } | null;
};

/** Omit `size` to take the column default: Medium. */
export type CompanionInsert = Omit<
  TablesInsert<"companions">,
  "id" | "user_id" | "created_at" | "updated_at" | "conditions" | "stat_block" | "size" | "portrait_focal_point"
> & {
  conditions?: AppliedCondition[];
  stat_block?: MonsterStatBlock | null;
  size?: MonsterSize;
  portrait_focal_point?: { x: number; y: number } | null;
};
export type CompanionUpdate = Partial<CompanionInsert>;
