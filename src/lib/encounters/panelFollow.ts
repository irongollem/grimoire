/**
 * What the runner's side panel shows (#1437 t4). It follows whoever's turn it is unless the DM picks someone else: a pick
 * lasts until the turn moves, a pin lasts until it is released. `activeId` is null where there is no turn to follow (the
 * lobby), and the caller gates that: the store already has an active combatant before the fight starts.
 */
export interface PanelFollow {
  pickedId: string | null;
  pinned: boolean;
}

export type PanelFollowStatus = "follows" | "picked" | "pinned";

export const FOLLOWING: PanelFollow = { pickedId: null, pinned: false };

export function shownId(state: PanelFollow, activeId: string | null): string | null {
  return state.pickedId ?? activeId;
}

/** Picking the pinned creature again keeps the pin; picking anyone else releases it. Null goes back to following. */
export function pick(state: PanelFollow, id: string | null): PanelFollow {
  return id === state.pickedId ? state : { pickedId: id, pinned: false };
}

/** Pins whoever is on show, the creature whose turn it is included; unpinning goes straight back to following. */
export function togglePin(state: PanelFollow, activeId: string | null): PanelFollow {
  if (state.pinned) return FOLLOWING;
  const shown = shownId(state, activeId);
  return shown === null ? state : { pickedId: shown, pinned: true };
}

export function onTurnChange(state: PanelFollow): PanelFollow {
  return state.pinned ? state : FOLLOWING;
}

/** A picked or pinned creature that left the fight cannot stay on show. */
export function onRoster(state: PanelFollow, presentIds: readonly string[]): PanelFollow {
  return state.pickedId !== null && !presentIds.includes(state.pickedId) ? FOLLOWING : state;
}

export function statusOf(state: PanelFollow, activeId: string | null): PanelFollowStatus | null {
  if (activeId === null) return null;
  if (state.pinned) return "pinned";
  return state.pickedId === null || state.pickedId === activeId ? "follows" : "picked";
}
