/**
 * The runner's "More" menu (#1437 run screen): the rare and the destructive actions, kept out of the bar so the
 * turn controls lead. The one bar draws it; what the bar shows as a button of its own is left out.
 */
import type { OverflowMenuEntry } from "@/components/common/overlays/OverflowMenu.vue";

export interface RunnerMoreState {
  /** The campaign's AI is on. */
  canGenerate: boolean;
  /** Autopilot is on: the item is ticked. */
  autopilot: boolean;
  /** Offer Table screen here (a narrow bar with a map has no button for it). */
  tableScreen?: boolean;
  /** Offer End fight here (a narrow bar has no button for it). */
  endInMenu?: boolean;
}

export function runnerMoreItems(state: RunnerMoreState): OverflowMenuEntry[] {
  const items: OverflowMenuEntry[] = [
    { key: "reroll-initiative", label: "Roll initiative again" },
    { key: "autopilot", label: "Autopilot for monsters", checked: state.autopilot },
  ];
  if (state.canGenerate) {
    items.push({ key: "generate-complication", label: "Generate a complication" });
    items.push({ key: "generate-reinforcements", label: "Generate reinforcements" });
  }
  if (state.tableScreen) items.push({ key: "table-screen", label: "Open table screen in a new window" });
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
