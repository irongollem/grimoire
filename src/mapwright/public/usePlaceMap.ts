/*
 * A place's map as the Atlas shows it (#1456): `{ picture, pins, scale }` for any place. For most places those are
 * its own `map_url`, `map_pins` and `map_scale`. For a window on an ancestor's map they are drawn and worked out
 * from the ancestor, and pins edited here are written there.
 */
import { computed, ref, shallowRef, toValue, watch, type MaybeRefOrGetter } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { LOCATIONS_QUERY_KEY, useAllLocations, useUpdateLocation } from "@/composables/locations/useLocations";
import { parseMapScale } from "@/lib/locations/mapScale";
import { supabase } from "@/lib/supabase";
import { fractionOfPoint } from "@/mapwright/lib/place/pins";
import { parseMapRecipe } from "@/mapwright/public/placeRecipe";
import { scaleUnit, screenUnits } from "@/mapwright/lib/place/units";
import { hostPins, parseWindow, windowHost, windowPins, windowScale, windowSentence, type WindowHost } from "@/mapwright/public/window";
import { drawWindow, type WindowDrawing } from "@/mapwright/public/windowPicture";
import type { MapUnits } from "@/mapwright/public/ink";
import type { View } from "@/mapwright/public/types";
import { wantedPublication } from "@/mapwright/public/windowShare";
import type { Location, LocationSummary, MapPin } from "@/types/location.types";

export const HOST_COLUMNS = "id, parent_id, location_type, name, map_url, map_recipe, map_pins, map_scale";
export type HostRow = Pick<Location, "id" | "parent_id" | "location_type" | "name" | "map_url" | "map_recipe" | "map_pins" | "map_scale">;

/** The ids above a place, nearest first. */
export function chainAbove(place: Pick<Location, "parent_id">, byId: ReadonlyMap<string, Pick<LocationSummary, "parent_id">>): string[] {
  const chain: string[] = [];
  let next = place.parent_id;
  while (next !== null && !chain.includes(next)) {
    chain.push(next);
    next = byId.get(next)?.parent_id ?? null;
  }
  return chain;
}

export async function readRows(ids: readonly string[]): Promise<HostRow[]> {
  const { data, error } = await supabase
    .from("locations")
    .select(HOST_COLUMNS)
    .in("id", [...ids])
    .overrideTypes<HostRow[], { merge: false }>();
  if (error) throw error;
  return data;
}

/** The rows of the places above this one, with their maps. `pending` tells "still reading" from "none". */
export function useRowsAbove(place: MaybeRefOrGetter<Location | null | undefined>) {
  const { data: places, isPending: placesPending } = useAllLocations(
    () => !!toValue(place),
    () => toValue(place)?.campaign_id ?? null,
  );
  const chain = computed(() => {
    const of = toValue(place);
    return of ? chainAbove(of, new Map((places.value ?? []).map((p) => [p.id, p]))) : [];
  });
  const { data: rows, isPending, error } = useQuery({
    // Under the locations key, so the campaign's doorbell redraws a window when its ancestor changes.
    queryKey: computed(() => [LOCATIONS_QUERY_KEY, "window-host", ...chain.value]),
    queryFn: () => readRows(chain.value),
    enabled: () => chain.value.length > 0,
  });
  const pending = computed(() => !!toValue(place) && (placesPending.value || (chain.value.length > 0 && isPending.value)));
  return { rows, pending, error };
}

/** The ancestor a place can be a window on, or is one of. Null while it is being read and where there is none. */
export function useWindowHost(place: MaybeRefOrGetter<Location | null | undefined>) {
  const { rows, pending, error } = useRowsAbove(place);
  const host = computed<WindowHost<HostRow> | null>(() => {
    const of = toValue(place);
    if (!of || !rows.value) return null;
    return windowHost(of, new Map(rows.value.map((row) => [row.id, row])));
  });
  return { host, pending, error };
}

/** `audience: "players"` draws a window as players may see it, for a screen they look at. */
export function usePlaceMap(place: MaybeRefOrGetter<Location | null | undefined>, options: { audience?: "players" } = {}) {
  // A place with a picture of its own shows that, its pins and its scale, whatever its recipe says.
  const window = computed<View | null>(() => (toValue(place)?.map_url ? null : parseWindow(toValue(place)?.map_recipe)));
  // Only a window needs what is above it.
  const { host, pending, error } = useWindowHost(() => (window.value ? toValue(place) : null));
  const { mutateAsync: updateLocation } = useUpdateLocation();

  /** A window whose ancestor has no map to look at any more is a place with no map. */
  const isWindow = computed(() => !!window.value && (pending.value || !!host.value || !!error.value));
  const unit = computed(() => parseMapScale(toValue(place)?.map_scale)?.unit ?? scaleUnit(screenUnits(host.value?.place.map_scale)));

  const drawing = ref(false);
  const failure = ref<string | null>(null);
  const picture = shallowRef<string | null>(null);
  // The players' drawing leaves names off by the list of places, so it needs that list itself.
  const places =
    options.audience === "players"
      ? useAllLocations(
          () => !!window.value,
          () => toValue(place)?.campaign_id ?? null,
        )
      : null;
  /** The last players' drawing made from a settled list: what stays up while the list is read again. */
  let held: { id: string; drawing: WindowDrawing } | null = null;
  function playerDrawing(of: Location, on: WindowHost<HostRow>): WindowDrawing | null {
    const list = places?.data.value;
    const settled = !places?.isFetching.value && !places?.isError.value;
    // A list without the window itself is not the whole list.
    if (settled && list?.some((p) => p.id === of.id)) {
      const wanted = wantedPublication(of, on, list);
      held = wanted && { id: of.id, drawing: wanted.drawing };
    }
    return held?.id === of.id ? held.drawing : null;
  }
  const request = computed<WindowDrawing | null>(() => {
    const of = toValue(place);
    const at = window.value;
    const on = host.value;
    if (!of || !at || !on) return null;
    if (places) return playerDrawing(of, on);
    const units: MapUnits = unit.value === "km" ? "metres" : "feet";
    return { recipe: on.recipe, window: at, name: of.name, sentence: windowSentence(of.location_type, on.place.name), units };
  });
  let latest = 0;
  watch(
    () => [toValue(place)?.id, JSON.stringify(request.value)] as const,
    async ([id], previous) => {
      const run = ++latest;
      // A redraw of the same place keeps its picture up; another place never shows this one's.
      if (id !== previous?.[0]) picture.value = null;
      failure.value = null;
      const asked = request.value;
      drawing.value = !!asked;
      if (!asked) {
        picture.value = null;
        return;
      }
      try {
        const url = await drawWindow(asked);
        if (run !== latest) return;
        picture.value = url;
      } catch (e) {
        if (run !== latest) return;
        failure.value = e instanceof Error ? e.message : String(e);
      }
      drawing.value = false;
    },
    { immediate: true },
  );

  const pins = computed<MapPin[]>(() => {
    const of = toValue(place);
    if (!of) return [];
    if (!window.value || !host.value) return of.map_pins;
    return windowPins(host.value.place.map_pins, host.value.view, window.value, of.id);
  });
  const scale = computed(() => {
    const of = toValue(place);
    if (!window.value) return of?.map_scale ?? null;
    return windowScale(window.value, unit.value);
  });

  /** The place with its map columns as they are shown: what the Atlas's map surfaces read. */
  const shown = computed<Location | null>(() => {
    const of = toValue(place);
    if (!of) return null;
    if (!window.value) return of;
    return { ...of, map_url: picture.value, map_pins: pins.value, map_scale: scale.value };
  });

  async function writePins(next: MapPin[]): Promise<void> {
    const of = toValue(place);
    if (!of) return;
    if (!window.value) {
      await updateLocation({ id: of.id, update: { map_pins: next } });
      return;
    }
    const on = host.value;
    if (!on) throw new Error("The map this window looks at is gone.");
    await updateLocation({ id: on.id, update: { map_pins: hostPins(on.place.map_pins, next, on.view, window.value, of.id) } });
  }

  return { window, isWindow, host, picture, pins, scale, shown, drawing, failure, writePins };
}

export type PlaceMap = ReturnType<typeof usePlaceMap>;

/** Where a window lies on the map it is seen from, as a zoom into it needs it (the Atlas's descent). */
export interface WindowZoom {
  /** The window's centre, as fractions of the outer picture. */
  at: { x: number; y: number };
  /** How many times narrower the window is than the outer view. */
  scale: number;
}

export function windowZoom(outer: View, window: View): WindowZoom {
  return { at: fractionOfPoint([window.cx, window.cy], outer), scale: outer.width / window.width };
}

/** The view a place's picture shows: its window, or what its own recipe was kept with. */
export function shownView(place: Pick<Location, "map_recipe">): View | null {
  return parseWindow(place.map_recipe) ?? parseMapRecipe(place.map_recipe)?.keptView ?? null;
}

/**
 * A child window of the map on screen, drawn ahead of a zoom into it; null when the child is no such window.
 * `outer` is the place on screen and `on` the map it is a window on, which is itself when it is not one.
 */
export async function peekWindow(
  childId: string,
  outer: Pick<Location, "id" | "name" | "map_recipe">,
  on: Pick<HostRow, "name" | "map_recipe" | "map_scale"> | null,
): Promise<(WindowZoom & { url: string }) | null> {
  const from = shownView(outer);
  const host = parseMapRecipe((on ?? outer).map_recipe);
  if (!from || !host) return null;
  const { data: child, error } = await supabase.from("locations").select("name, parent_id, location_type, map_recipe").eq("id", childId).single();
  if (error) throw error;
  const window = child.parent_id === outer.id ? parseWindow(child.map_recipe) : null;
  if (!window) return null;
  const units = screenUnits((on as HostRow | null)?.map_scale ?? null);
  const url = await drawWindow({ recipe: host, window, name: child.name, sentence: windowSentence(child.location_type, (on ?? outer).name), units });
  return { url, ...windowZoom(from, window) };
}
