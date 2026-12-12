import type { CombatantDef } from "@/types/encounter.types";

/**
 * Who is in a fight, in one line (#1437): creatures by name with their counts summed over every slot, then the
 * heroes. "Working Hobnock ×3, Bandit Captain · 8 heroes". A creature whose name cannot be resolved is left out.
 */
export function rosterLine(
  combatants: readonly Pick<CombatantDef, "monster_id" | "npc_id" | "custom_name" | "count">[],
  heroCount: number,
  nameOf: (slot: Pick<CombatantDef, "monster_id" | "npc_id">) => string | undefined,
): string {
  const counts = new Map<string, number>();
  for (const slot of combatants) {
    const name = slot.custom_name || nameOf(slot);
    if (!name) continue;
    counts.set(name, (counts.get(name) ?? 0) + slot.count);
  }
  const creatures = [...counts].map(([name, count]) => (count > 1 ? `${name} ×${count}` : name)).join(", ");
  const heroes = heroCount > 0 ? `${heroCount} ${heroCount === 1 ? "hero" : "heroes"}` : "";
  return [creatures, heroes].filter(Boolean).join(" · ");
}
