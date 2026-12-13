/**
 * Adding several places under one at once (11 Dec 2026: "under Bryn Shander add Town Hall, Council Hall and Stables,
 * but I can only do one at a time"). The DM types names separated by commas or new lines into a place's "Add child…"
 * box; this works out what each name would do, so the panel can show every one before anything is made.
 *
 * A name that is already a place of the DM's is offered as a move, not a duplicate: a bulk create shows every entry,
 * matches it against what exists, and defaults to linking (the document import duplicated monsters the DM owned).
 * A name already under this place does nothing. The place itself and its ancestors are never moved under it, which
 * would make a loop; a name matching one of those is offered as a new place.
 */
import type { LocationSummary } from "@/types/location.types";

type PlacePick = Pick<LocationSummary, "id" | "name" | "parent_id">;

/** One typed name: the place of that name already under this one, if any, and every place it could be (unread once it is here). */
export interface ChildPlan {
  name: string;
  here: PlacePick | null;
  matches: PlacePick[];
}

/** What the DM chose for a name: make a new place, move the existing place with this id, or leave it out. */
export type ChildChoice = "new" | "skip" | `move:${string}`;

const key = (name: string) => name.trim().toLocaleLowerCase();

/** The names typed, in order, trimmed, blank and repeated ones (any case) left out. */
export function splitChildNames(text: string): string[] {
  const seen = new Set<string>();
  return text
    .split(/[,\n]/)
    .map((name) => name.trim())
    .filter((name) => {
      const k = key(name);
      if (k === "" || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
}

/** This place and every place above it: none of them may become its child. */
export function selfAndAncestors(placeId: string, places: readonly PlacePick[]): Set<string> {
  const byId = new Map(places.map((p) => [p.id, p]));
  const out = new Set<string>();
  for (let at: string | null | undefined = placeId; at && !out.has(at); at = byId.get(at)?.parent_id) out.add(at);
  return out;
}

/** Each typed name under `placeId`: already here, or the existing places it could be (moving one beats a duplicate). */
export function planChildren(text: string, placeId: string, places: readonly PlacePick[]): ChildPlan[] {
  const blocked = selfAndAncestors(placeId, places);
  return splitChildNames(text).map((name) => {
    const same = places.filter((p) => key(p.name) === key(name) && !blocked.has(p.id));
    return {
      name,
      here: same.find((p) => p.parent_id === placeId) ?? null,
      matches: same,
    };
  });
}

/** The choice offered first: nothing for a name already here, else move the first match, else a new place. */
export function defaultChoice(plan: ChildPlan): ChildChoice {
  if (plan.here) return "skip";
  return plan.matches[0] ? `move:${plan.matches[0].id}` : "new";
}

/** What a set of choices makes: the names to create and the ids of the places to move under the parent. */
export function batchFrom(plans: readonly ChildPlan[], choices: ReadonlyMap<string, ChildChoice>): { create: string[]; move: string[] } {
  const create: string[] = [];
  const move: string[] = [];
  for (const plan of plans) {
    const choice = choices.get(plan.name) ?? defaultChoice(plan);
    if (choice === "new") create.push(plan.name);
    else if (choice.startsWith("move:")) move.push(choice.slice("move:".length));
  }
  return { create, move };
}
