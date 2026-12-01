import { ordinal } from "@/lib/ordinal";
import type { SpellSlotEntry } from "@/types/party.types";

export type SpellSlotPool = SpellSlotEntry["pool"];

export function spellSlotKey(slot: SpellSlotEntry): string {
  return `${slot.pool}:${slot.level}`;
}

const POOL_PREFIX: Record<SpellSlotPool, string> = { spellcasting: "", pact: "Pact ", temporary: "Created " };

/** A slot's short name ("2nd", "Pact 2nd"): two pools can hold slots of one level. */
export function slotShortName(slot: Pick<SpellSlotEntry, "pool" | "level">): string {
  return `${POOL_PREFIX[slot.pool]}${ordinal(slot.level)}`;
}

/** Available slots that can legally cast a spell, ordered from lowest to highest. */
export function availableSlotsForSpell(
  spellLevel: number,
  slots: SpellSlotEntry[],
): SpellSlotEntry[] {
  if (spellLevel <= 0) return [];
  return slots
    .filter((slot) => slot.level >= spellLevel && slot.used < slot.max)
    .sort((a, b) => a.level - b.level);
}

export function canCastWithSlot(spellLevel: number, slots: SpellSlotEntry[]): boolean {
  return spellLevel === 0 || availableSlotsForSpell(spellLevel, slots).length > 0;
}
