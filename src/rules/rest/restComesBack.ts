import { getExhaustionLevel } from "../conditions";
import { poolLabel, type GrantedFeature } from "../features/characterFeatures";
import { wildShapeRulesFor } from "../wildshape";
import { restSheetUpdate } from "./restSheetUpdate";
import type { CharacterSpell } from "@/types/spell.types";
import type { PartyMember, SpellSlotEntry } from "@/types/party.types";

export interface RestReturn {
  kind: "hit_points" | "resources" | "spell_slots" | "innate_spells" | "wild_shape" | "hit_dice" | "death_saves" | "exhaustion";
  /** Short noun, for a sentence ("Second Wind and Action Surge come back"). */
  name: string;
  /** A checklist line. */
  line: string;
}

export interface RestComesBackInput {
  member: Pick<PartyMember, "resources_used" | "wildshapes_used" | "wildshape_state" | "conditions" | "ruleset" | "death_save_successes" | "death_save_failures">;
  rest: "short" | "long";
  /** The member's spell slots as the sheet shows them. */
  spellSlots: readonly SpellSlotEntry[];
  /** The granted features, for what a spent pool is called. */
  features: readonly GrantedFeature[];
  spells: readonly Pick<CharacterSpell, "source_type" | "uses_per_day" | "uses_remaining" | "resets_on">[];
  /** Hit points now and the maximum the rest leaves; null while not known. */
  hp: { current: number; max: number } | null;
  /** Slow Natural Healing: a long rest heals nothing by itself. */
  slowHealing: boolean;
  /** Spent hit dice a long rest gives back (`longRestHitDice`); 0 when the caller says it elsewhere. */
  hitDiceBack: number;
}

/**
 * What a rest gives this character back right now: only what is spent, as `take_spellcasting_rest` and `restSheetUpdate`
 * restore it. The rest dialog and the Hearth's rest card both read this, so they cannot promise different things. What a
 * carried magic item recharges is not here: only the server knows it, once the rest is taken.
 */
export function restComesBack({ member, rest, spellSlots, features, spells, hp, slowHealing, hitDiceBack }: RestComesBackInput): RestReturn[] {
  const long = rest === "long";
  const out: RestReturn[] = [];
  const add = (kind: RestReturn["kind"], name: string, line: string) => out.push({ kind, name, line });

  if (long && !slowHealing && hp !== null && hp.current < hp.max) add("hit_points", "your hit points", "Full HP restored");

  // A long rest gives every pool back; a short one a short-rest pool, and `short_rest_regain` uses of a long-rest pool.
  const spent = Object.entries(member.resources_used).filter(([, use]) => use.used > 0);
  if (long) {
    if (spent.length > 0) add("resources", "class resources", "All class resources restored");
  } else {
    const order = features.flatMap((f) => (f.mechanics.uses ? [f.mechanics.uses] : []));
    const rank = (key: string) => {
      const at = order.findIndex((uses) => uses.key === key);
      return at === -1 ? order.length : at;
    };
    for (const [key, use] of spent.sort(([a], [b]) => rank(a) - rank(b))) {
      const regain = use.rest === "short" ? use.used : Math.min(use.used, use.short_rest_regain === undefined ? 0 : use.short_rest_regain);
      if (regain <= 0) continue;
      const uses = order.find((u) => u.key === key);
      const label = uses ? uses.label : poolLabel([], key);
      const name = regain < use.used ? `${regain} ${regain === 1 ? "use" : "uses"} of ${label}` : label;
      add("resources", name, `${name} restored`);
    }
  }

  // A short rest gives Pact Magic's slots back; a long rest every slot. Slots that were created just end.
  if (long) {
    if (spellSlots.some((s) => s.pool !== "temporary" && s.used > 0)) add("spell_slots", "spell slots", "All spell slots restored");
  } else if (spellSlots.some((s) => s.recovery === "short" && s.used > 0)) {
    add("spell_slots", "Pact Magic slots", "Pact Magic slots restored");
  }

  const innateSpent = spells.some(
    (s) =>
      s.source_type !== "class" &&
      s.uses_per_day !== null &&
      // A count never written reads as none left, as the Spells tab reads it.
      (s.uses_remaining ?? 0) < s.uses_per_day &&
      (s.resets_on === "short_rest" || (long && s.resets_on === "long_rest")),
  );
  if (innateSpent) add("innate_spells", "innate spell uses", "Innate spell uses restored");

  const wildUsed = member.wildshapes_used === undefined || member.wildshapes_used === null ? 0 : member.wildshapes_used;
  const wildRules = wildShapeRulesFor(null, [], member.ruleset);
  const wildAfter = restSheetUpdate(member, rest, wildRules).wildshapes_used;
  if ((wildAfter !== undefined && wildAfter < wildUsed) || (long && member.wildshape_state)) {
    const one = !long && wildRules.shortRestRegain === 1;
    add("wild_shape", one ? "one Wild Shape use" : "Wild Shape uses", one ? "One Wild Shape use restored" : "Wild Shape uses restored");
  }

  if (!long) return out;

  if (hitDiceBack > 0) {
    const dice = `${hitDiceBack} expended hit ${hitDiceBack === 1 ? "die" : "dice"}`;
    add("hit_dice", dice, `${dice} regained`);
  }
  if (member.death_save_successes > 0 || member.death_save_failures > 0) add("death_saves", "death saves", "Death saves cleared");
  const exhaustion = getExhaustionLevel(member.conditions);
  if (exhaustion > 0) add("exhaustion", "a level of Exhaustion", `Exhaustion eases to level ${exhaustion - 1}`);
  return out;
}
