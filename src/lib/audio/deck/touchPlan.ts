import type { LaunchMode } from "@/types/sound.types";

/**
 * What a finger on a pad means, decided once when it lands (the maintainer's
 * touch rules for the one-deck soundboard). Kept pure so the whole table is
 * testable without a DOM or a clock.
 *
 * A pad has up to two thresholds. `fireAtMs` is when a still finger starts
 * playing it (a Gate or Repeat pad is an instrument: the hold is the sound).
 * `editAtMs` is when a still finger opens the pad's sheet instead. Whatever
 * has not happened when the finger lifts is `onLift`.
 */

/** A still finger this long is playing a held pad: on a phone the same touch may be a scroll until then. */
export const TOUCH_HOLD_MS = 120;
/** A still finger this long opens the pad's sheet. */
export const EDIT_HOLD_MS = 600;

export interface TouchPlan {
  fireAtMs: number | null;
  editAtMs: number | null;
  /** What a lift before both thresholds does: play a tap, or select the pad for editing. */
  onLift: "press" | "select";
}

export function touchPlan({ editing, holdToEdit, mode }: { editing: boolean; holdToEdit: boolean; mode: LaunchMode }): TouchPlan {
  // An unlocked deck never plays by touch: a tap selects, a hold opens the sheet.
  if (editing) return { fireAtMs: null, editAtMs: EDIT_HOLD_MS, onLift: "select" };
  // The dock has no sheet to open, so a held finger plays as it always did.
  if (!holdToEdit) return { fireAtMs: TOUCH_HOLD_MS, editAtMs: null, onLift: "press" };
  // A gate or repeat pad is held to be played, so it can never be held to be edited.
  if (mode === "gate" || mode === "repeat") return { fireAtMs: TOUCH_HOLD_MS, editAtMs: null, onLift: "press" };
  return { fireAtMs: null, editAtMs: EDIT_HOLD_MS, onLift: "press" };
}
