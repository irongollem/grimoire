import type { Monster } from "@/types/monster.types";

/** The line under a combatant's name: a hero's class and level, a monster's size and type, or "NPC". */
export function combatantDescriptor(input: {
  /** Set for a party member; `classLabel` is what `useMemberClassLabels` says. */
  hero: { classLabel: string; level: number | null } | null;
  monster: Pick<Monster, "size" | "monster_type"> | null;
  isNpc: boolean;
}): string {
  const { hero, monster, isNpc } = input;
  if (hero) {
    // A multiclass label ("Fighter 4 / Wizard 3") already carries the levels.
    return hero.classLabel.includes(" / ")
      ? hero.classLabel
      : [hero.classLabel, hero.level].filter((part) => part !== null && part !== "").join(" ");
  }
  if (monster) return `${monster.size.charAt(0).toUpperCase()}${monster.size.slice(1)} ${monster.monster_type}`;
  return isNpc ? "NPC" : "";
}
