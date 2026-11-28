/** `apply_level_up`'s refusal when the picks sent differ from what the level requires. */
const PICK_COUNT_MISMATCH = /requires (\d+) spell and (\d+) cantrip choices/;

export const SPELL_PICKS_CHANGED_MESSAGE =
  "This level's spell picks changed. Check the spell step and confirm again.";

/** Whether the server refused the level for the number of spells or cantrips picked. */
export function isPickCountMismatch(message: string): boolean {
  return PICK_COUNT_MISMATCH.test(message);
}

/** The words a player sees for a failed level-up: the server's own, except for the pick-count refusal. */
export function levelUpErrorMessage(message: string): string {
  return isPickCountMismatch(message) ? SPELL_PICKS_CHANGED_MESSAGE : message;
}
