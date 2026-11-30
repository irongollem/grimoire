import { safeLocalStorage } from "@/lib/safeLocalStorage";
import { ref, readonly } from "vue";
import { NORMAL_ROLL, type RollModeKey } from "@/lib/dice/diceRules";

/**
 * The roll option (5e: advantage/disadvantage) a player picked on the sheet for their NEXT roll
 * it applies to. One
 * module-level value, so the control on the sheet and every roll button agree
 * without each call site passing it along: `usePromptedRoll` takes it for the
 * roll and puts it back to a normal roll (or gives it back if the roll is cancelled), so a pick never lingers into a roll the
 * player did not mean it for.
 */
const next = ref<RollModeKey>(NORMAL_ROLL);

/** Read-only, for controls that show the pick. */
export const nextRollMode = readonly(next);

export function setNextRollMode(mode: RollModeKey): void {
  next.value = mode;
}

/**
 * Hand over the pending pick and reset it. The pick is one more source for the
 * roll to combine with the rest, undecided: the active system combines every
 * source at once (5e: any advantage against any disadvantage is a straight roll).
 */
export function takePickedMode(): RollModeKey {
  const picked = next.value;
  next.value = NORMAL_ROLL;
  return picked;
}

/** Give a pick back, for a roll that was cancelled and so never used it. */
export function restorePickedMode(picked: RollModeKey): void {
  next.value = picked;
}

const HINT_KEY = "grimoire_roll_mode_hint_seen";

/** True once the long-press tip has been shown on this device. */
export function rollModeHintSeen(): boolean {
  try {
    return safeLocalStorage().getItem(HINT_KEY) === "1";
  } catch {
    return false;
  }
}

export function markRollModeHintSeen(): void {
  try {
    safeLocalStorage().setItem(HINT_KEY, "1");
  } catch {
    // Storage can be blocked; the tip then shows again, which is harmless.
  }
}
