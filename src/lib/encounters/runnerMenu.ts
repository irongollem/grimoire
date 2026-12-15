/**
 * The runner's "More" menu (#1437 run screen): the rare and the destructive actions, kept out of the bar so the
 * turn controls lead. The one bar draws it; what the bar shows as a button of its own is left out.
 */
import type { OverflowMenuEntry } from "@/components/common/overlays/OverflowMenu.vue";

/** The key prefix of a View toggle in the menu: `view:grid` flips the `grid` toggle. */
export const VIEW_PREFIX = "view:";

export interface RunnerMoreState {
  /** The campaign's AI is on. */
  canGenerate: boolean;
  /** Autopilot is on: the item is ticked. */
  autopilot: boolean;
  /** Offer Table screen here (a narrow bar with a map has no button for it). */
  tableScreen?: boolean;
  /** Offer End fight here (a narrow bar has no button for it). */
  endInMenu?: boolean;
  /** Offer Previous turn here (a tablet's compact bar has no button for it; a phone has the foot bar). */
  prevTurn?: { disabled: boolean; reason?: string };
  /** Offer Look up here (a compact bar has no button for it). */
  lookUp?: boolean;
  /** Offer the manual page here (a compact bar has no info link for it). */
  help?: boolean;
  /** The View toggles, listed here as ticks with a Reset view (a compact bar has no View button). Absent: none. */
  view?: { key: string; label: string; checked: boolean }[];
}

export function runnerMoreItems(state: RunnerMoreState): OverflowMenuEntry[] {
  const items: OverflowMenuEntry[] = [];
  if (state.prevTurn) items.push({ key: "prev-turn", label: "Previous turn", disabled: state.prevTurn.disabled, reason: state.prevTurn.reason });
  items.push(
    { key: "reroll-initiative", label: "Roll initiative again" },
    { key: "autopilot", label: "Autopilot for monsters", checked: state.autopilot },
  );
  if (state.canGenerate) {
    items.push({ key: "generate-complication", label: "Generate a complication" });
    items.push({ key: "generate-reinforcements", label: "Generate reinforcements" });
  }
  if (state.lookUp) items.push({ key: "look-up", label: "Look up" });
  if (state.tableScreen) items.push({ key: "table-screen", label: "Open table screen in a new window" });
  if (state.view) {
    for (const v of state.view) items.push({ key: `${VIEW_PREFIX}${v.key}`, label: `View: ${v.label}`, checked: v.checked });
    items.push({ key: "reset-view", label: "Reset view" });
  }
  if (state.help) items.push({ key: "help", label: "How the runner works" });
  items.push({ key: "abandon", label: "Abandon fight…", danger: true });
  if (state.endInMenu) items.push({ key: "end-fight", label: "End fight", danger: true });
  return items;
}

/**
 * What the Tools button's badge counts, from the one place every bar reads it: events not yet fired, traps, and
 * events waiting for an answer, which is what the DM may still need from the sheet.
 */
export function toolsBadgeCount(source: {
  events: readonly { id: string }[];
  eventsFired: readonly string[];
  traps: readonly unknown[];
  pendingEvents: readonly unknown[];
}): number {
  return source.events.filter((e) => !source.eventsFired.includes(e.id)).length + source.traps.length + source.pendingEvents.length;
}
