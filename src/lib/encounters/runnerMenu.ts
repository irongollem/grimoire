/**
 * The runner's "More" menu (#1437 t10): the rare and the destructive actions, kept out of the header so the turn
 * controls lead. Every header draws it from here, so an entry is named and ordered the same on each. A header
 * leaves out what it shows as its own button.
 */
import type { OverflowMenuEntry } from "@/components/common/overlays/OverflowMenu.vue";

export interface RunnerMoreState {
  /** The fight is under way, so initiative can be rolled again; in the lobby Start fight is the one way to roll. */
  started?: boolean;
  /** A campaign is active, so there are players to share with. */
  canShare: boolean;
  isLive: boolean;
  goingLive: boolean;
  /** No session is running, and sharing starts one, so the entry says so. */
  startsSession?: boolean;
  /** The campaign's AI is on. */
  canGenerate: boolean;
  /** Pass to offer autopilot here; its value is whether it is on. */
  autopilot?: boolean;
  /** Pass to say there is no battle map: the entry is shown disabled, with this as why. */
  battleMapReason?: string;
  tableScreen?: boolean;
  manual?: boolean;
  /** For a header with no End combat button of its own. */
  endInMenu?: boolean;
}

export function runnerMoreItems(state: RunnerMoreState): OverflowMenuEntry[] {
  const items: OverflowMenuEntry[] = [];
  if (state.started) items.push({ key: "reroll-initiative", label: "Roll initiative again" });
  if (state.autopilot !== undefined) {
    items.push({ key: "autopilot", label: "Autopilot for monsters", checked: state.autopilot });
  }
  if (state.canGenerate) {
    items.push({ key: "generate-complication", label: "Generate a complication" });
    items.push({ key: "generate-reinforcements", label: "Generate reinforcements" });
  }
  if (state.canShare) {
    items.push({
      key: "share",
      label: state.isLive
        ? "Stop sharing with players"
        : state.startsSession
          ? "Share with players (starts the session)"
          : "Share with players",
      disabled: state.goingLive,
    });
  }
  if (state.tableScreen) items.push({ key: "table-screen", label: "Open table screen in a new window" });
  if (state.battleMapReason !== undefined) {
    // An empty reason is the moment before the place has loaded: still nothing to open, and nothing to say yet.
    items.push({ key: "battle-map", label: "Battle map", disabled: true, reason: state.battleMapReason || undefined });
  }
  if (state.manual) items.push({ key: "manual", label: "How the runner works" });
  items.push({ key: "abandon", label: "Abandon fight…", danger: true });
  if (state.endInMenu) items.push({ key: "end-combat", label: "End combat", danger: true });
  return items;
}
