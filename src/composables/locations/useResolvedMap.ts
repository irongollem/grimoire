/**
 * The map on the Atlas table for a place (#1460, frames 07, 08 and 09): its own, the one above it that holds it, or
 * the stand-in. The rules are `lib/locations/resolveMap`; this reads the rows they need and, on a borrowed map,
 * writes the place's pin.
 */
import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useAllLocations, useLocation } from "@/composables/locations/useLocations";
import { buildMapStack, type MapStack } from "@/lib/locations/mapStack";
import { litOn, resolveMap, type Lit, type ResolvedMap, type ResolveRow } from "@/lib/locations/resolveMap";
import { standInStack } from "@/lib/locations/standIn";
import { usePlaceMap, useRowsAbove, type PlaceMap } from "@/mapwright/public/usePlaceMap";
import type { Location, MapPin } from "@/types/location.types";

export function useResolvedMap(place: MaybeRefOrGetter<Location | null>) {
  const { rows, pending, error } = useRowsAbove(place);
  const { data: places } = useAllLocations(
    () => !!toValue(place),
    () => toValue(place)?.campaign_id ?? null,
  );

  /** The places above, nearest first: what the list says of each, with its map columns. Null while being read. */
  const above = computed<ResolveRow[] | null>(() => {
    const of = toValue(place);
    if (!of || pending.value || error.value) return null;
    const listed = new Map((places.value ?? []).map((row) => [row.id, row]));
    const read = new Map((rows.value ?? []).map((row) => [row.id, row]));
    const chain: ResolveRow[] = [];
    const seen = new Set([of.id]);
    let next = of.parent_id;
    while (next !== null && !seen.has(next)) {
      seen.add(next);
      const slim = listed.get(next);
      const full = read.get(next);
      if (!slim || !full) break;
      chain.push({ ...slim, ...full });
      next = full.parent_id;
    }
    return chain;
  });

  const resolved = computed<ResolvedMap | null>(() => {
    const of = toValue(place);
    if (!of || !above.value) return null;
    const hasChildren = (places.value ?? []).some((row) => row.parent_id === of.id);
    return resolveMap(of, above.value, hasChildren);
  });

  const hostId = computed(() => {
    const at = resolved.value;
    return at?.kind === "borrowed" || at?.kind === "plan" ? at.hostId : null;
  });
  const { data: hostRow } = useLocation(hostId);

  /** The row whose map is on screen. Null on the stand-in, and until a borrowed map's row is read. */
  const mapPlace = computed<Location | null>(() => {
    if (resolved.value?.kind === "own") return toValue(place);
    return (hostId.value !== null && hostRow.value) || null;
  });

  const map: PlaceMap = usePlaceMap(mapPlace);

  const stack = computed<MapStack>(() => (resolved.value?.kind === "standin" ? standInStack() : buildMapStack(map.shown.value)));

  /** The room of the site's plan this place is, to be lit (frame 27). */
  const litRoomId = computed(() => (resolved.value?.kind === "plan" ? resolved.value.litRoomId : null));

  /** From the pins as shown, so a window as the host lights the right spot. */
  const lit = computed<Lit>(() => {
    const of = toValue(place);
    const at = resolved.value;
    if (!of || at?.kind !== "borrowed") return null;
    const host = mapPlace.value;
    // Until the host's row (and, for a window, the map it looks at) is here, the rows above are what is known.
    if (!host || !above.value || (map.window.value && !map.host.value)) return at.lit;
    const between = above.value.slice(0, above.value.findIndex((row) => row.id === host.id));
    return litOn(of, between, map.pins.value);
  });

  /** Puts this place's pin on the map it is borrowing, or moves it there. */
  async function putPin(at: { x: number; y: number }): Promise<void> {
    const of = toValue(place);
    const on = resolved.value;
    if (!of || on?.kind !== "borrowed" || !mapPlace.value) throw new Error("There is no map here to pin this place on.");
    const pins = map.pins.value;
    const mine = pins.find((pin) => pin.child_location_id === of.id);
    if (!mine && !on.canPin) throw new Error(`${of.name} cannot be pinned on this map.`);
    const placed: MapPin = {
      child_location_id: of.id,
      child_name: of.name,
      child_type: of.location_type,
      child_image_url: of.image_url,
      x: at.x,
      y: at.y,
      visible_to_players: mine?.visible_to_players ?? true,
    };
    await map.writePins(mine ? pins.map((pin) => (pin === mine ? placed : pin)) : [...pins, placed]);
  }

  return { resolved, mapPlace, map, stack, lit, litRoomId, putPin, error };
}
