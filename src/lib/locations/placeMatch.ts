/*
 * "Place all" matching by name (#1460, design 13 frame 11: "4 matched a drawn building by name"). A place stands on a
 * drawn landmark when its name is the landmark's lettering: the same words once trimmed and put in one case, nothing
 * fuzzier. A name that two landmarks carry stays unmatched and is spread, since there is no telling which was meant.
 */
import type { Point } from "@/lib/locations/mapPose";

export interface NamedSpot extends Point {
  name: string;
}

const key = (name: string) => name.trim().toLocaleLowerCase();

/** child id -> where that child stands on the drawn map, for each child with exactly one landmark of its name. */
export function matchByName(children: readonly { id: string; name: string }[], spots: readonly NamedSpot[]): Map<string, Point> {
  const byName = new Map<string, NamedSpot[]>();
  for (const spot of spots) {
    const k = key(spot.name);
    if (k) byName.set(k, [...(byName.get(k) ?? []), spot]);
  }
  const anchors = new Map<string, Point>();
  // A name two of the places share is as unclear as one two landmarks share: neither takes the building.
  const claimed = new Map<string, number>();
  for (const child of children) claimed.set(key(child.name), (claimed.get(key(child.name)) ?? 0) + 1);
  for (const child of children) {
    const found = byName.get(key(child.name));
    if (found?.length === 1 && claimed.get(key(child.name)) === 1) anchors.set(child.id, { x: found[0].x, y: found[0].y });
  }
  return anchors;
}
