import { parseBonusDice, sortBonusDice, type BonusDie } from "./bonusDice.ts";
import { NORMAL_ROLL, type DiceRules, type RollModeKey, type RollOffer } from "./diceRules.ts";

/** Everything a roll is asked with before any offer is ticked. */
export interface RollBasis {
  /** Every source's option, undecided; the system's rules combine them once. */
  modes: readonly RollModeKey[];
  modifier: number;
  bonus: readonly BonusDie[];
  floor: number | null;
}

/** What the roll will actually be, once the ticked offers are folded in. */
export interface RollPlan {
  mode: RollModeKey;
  /** Every source's option, undecided (the basis's and the ticked offers'), as combined into `mode`. */
  modes: RollModeKey[];
  modifier: number;
  bonus: BonusDie[];
  floor: number | null;
  /** Offer terms that could not be used, for the caller to report. */
  unreadable: string[];
}

/**
 * Folds the ticked offers into a roll's basis and decides the one option that
 * applies, once, over every source (never pairwise: one advantage and one
 * disadvantage must stay a straight roll whatever a third source says). Ids
 * that name no offer are ignored. Pure, so the prompt that shows the faces
 * needed and the code that scores them can never disagree.
 */
export function planRoll(
  rules: DiceRules,
  basis: RollBasis,
  offers: readonly RollOffer[],
  acceptedIds: readonly string[],
): RollPlan {
  const taken = offers.filter((o) => acceptedIds.includes(o.id));
  const modes = [...basis.modes];
  let modifier = basis.modifier;
  const bonus = [...basis.bonus];
  let floor = basis.floor;
  const unreadable: string[] = [];
  for (const offer of taken) {
    if (offer.mode !== undefined) modes.push(offer.mode);
    if (offer.modifier !== undefined) modifier += offer.modifier;
    if (offer.dice !== undefined) {
      const read = parseBonusDice([offer.dice]);
      bonus.push(...read.dice);
      modifier += read.flat;
      unreadable.push(...read.unreadable);
    }
    if (offer.floor !== undefined) floor = floor === null ? offer.floor : Math.max(floor, offer.floor);
  }
  return {
    mode: modes.length === 0 ? NORMAL_ROLL : rules.combine(modes),
    modes,
    modifier,
    bonus: sortBonusDice(bonus),
    floor,
    unreadable,
  };
}
