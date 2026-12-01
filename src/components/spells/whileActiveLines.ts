import { describePassive } from "@/components/features/mechanics/passiveKinds";
import { whileActiveOf } from "@/rules/activeEffects";
import type { Spell } from "@/types/spell.types";

/** What a spell does to its target while it lasts (#911 wave 10), one line each, as a sheet words it; none for a spell that does nothing the rules can act on. */
export function whileActiveLines(spell: Pick<Spell, "while_active">): string[] {
  return whileActiveOf(spell).map(describePassive);
}
