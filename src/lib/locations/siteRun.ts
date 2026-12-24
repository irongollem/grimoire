// ── Site runner: pure derivations (#791, epic #780) ─────────────────────────
//
// `QuestSiteHandoff` and the quest beat panel answer two questions that are easy to get subtly wrong,
// so both live here — pure and colocated-tested — rather than inline in the
// component.

import { OUTSIDE_WAY } from "@/lib/locations/doors";

/** The shape `reachableRoomIds` needs from a `location_doors` row. Typed
 *  against the fields it actually reads, same convention as `SiblingOrder`
 *  in `lib/locations/tree.ts`, so a raw query row satisfies it structurally.
 *  `id` was added for #868's `unlockedDoorIds` — a locked door is looked up
 *  by it, not by the pair of endpoints, since two rooms may have more than
 *  one door between them. */
export interface DoorEdge {
  id: string;
  from_location_id: string;
  /** Null for a one-sided door (#884) — an edge with a region on only one
   *  side, leading to untraced space. `reachableRoomIds` below ignores it: a
   *  party cannot walk through a doorway with no room on the other side of
   *  it yet. */
  to_location_id: string | null;
  /** Out into the place the site's rooms sit in (#1468): rooms with such ways reach each other through it. */
  leads_out: boolean;
  is_one_way: boolean;
  starts_locked: boolean;
}

/**
 * The room (if any) of `siteRoomIds` the party currently occupies.
 *
 * `campaigns.current_location_id` is the single source of the party's
 * position (see `lib/partyPosition.ts`) — this only asks whether that place
 * happens to be one of *this* site's rooms. It is `null` both when nobody
 * knows where the party is and when the party is somewhere else entirely —
 * the site itself rather than a named room, a different site, or nowhere at
 * all — and the surface treats every one of those the same way: there is no
 * "current room" to render.
 */
export function partyRoomInSite(
  campaignLocationId: string | null,
  siteRoomIds: readonly string[],
): string | null {
  if (campaignLocationId === null) return null;
  return siteRoomIds.includes(campaignLocationId) ? campaignLocationId : null;
}

/**
 * Every room reachable from `fromRoomId` by crossing doors that are not
 * `starts_locked` — or that are, but have since been unlocked in play —
 * following `is_one_way` direction where it applies. Includes `fromRoomId`
 * itself — the party is trivially "there" already.
 *
 * #791 read `starts_locked` alone because no live unlock fact existed yet;
 * #868 adds one (`location_state_events`' `unlocked` door fact) without
 * changing this function's shape, exactly as that story's comment predicted
 * — `unlockedDoorIds` is consulted only for a door that `starts_locked`,
 * never as a way to lock a door this table doesn't otherwise think is
 * locked. `starts_locked` itself stays authored prep and is never mutated by
 * play (see `types/locationDoor.types.ts`).
 *
 * A locked-and-not-yet-unlocked door is dropped from the graph in *both*
 * directions — whichever side the party is standing on, it has not been
 * opened from either side.
 */
export function reachableRoomIds(
  fromRoomId: string,
  doors: readonly DoorEdge[],
  unlockedDoorIds: ReadonlySet<string> = new Set(),
): Set<string> {
  const adjacency = new Map<string, string[]>();
  const addEdge = (from: string, to: string) => {
    const existing = adjacency.get(from);
    if (existing) existing.push(to);
    else adjacency.set(from, [to]);
  };
  for (const door of doors) {
    const farEnd = door.leads_out ? OUTSIDE_WAY : door.to_location_id;
    if (farEnd === null) continue; // leads to untraced space — nowhere to walk yet
    if (door.starts_locked && !unlockedDoorIds.has(door.id)) continue;
    addEdge(door.from_location_id, farEnd);
    if (!door.is_one_way) addEdge(farEnd, door.from_location_id);
  }

  const reached = new Set<string>([fromRoomId]);
  const queue: string[] = [fromRoomId];
  while (queue.length) {
    const current = queue.shift()!;
    for (const next of adjacency.get(current) ?? []) {
      if (reached.has(next)) continue;
      reached.add(next);
      queue.push(next);
    }
  }
  reached.delete(OUTSIDE_WAY); // the street is walked through, never one of the rooms
  return reached;
}

/**
 * What the run surfaces show as reachable: `reachableRoomIds` from the
 * party's room, or `null` when there is nothing to derive it from.
 *
 * `null` means "make no claim": every room renders and moves as normal. That
 * is the answer in two cases. The party is not in a room of this site yet, so
 * there is nowhere to be unreachable from. Or the site has no way out with a
 * room on both sides, so the graph is empty and says nothing about how the
 * rooms connect. Until 2 Oct 2026 the second case fell through to
 * `reachableRoomIds`, which returned the party's own room alone: a site with
 * rooms and no doors drawn locked the party into the first room clicked.
 *
 * Reachability is advice in any case. The DM can move the party into a room
 * this set leaves out (`useMoveParty` asks first); it only decides what the
 * surfaces dim and caption.
 */
export function siteReachability(
  fromRoomId: string | null,
  doors: readonly DoorEdge[],
  unlockedDoorIds: ReadonlySet<string> = new Set(),
): Set<string> | null {
  if (fromRoomId === null) return null;
  if (!doors.some((door) => door.to_location_id !== null || door.leads_out)) return null;
  return reachableRoomIds(fromRoomId, doors, unlockedDoorIds);
}
