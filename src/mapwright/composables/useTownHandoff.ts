/*
 * What the land above a town says about its spot, read afresh for "Roll a map" (decision 12). The land is grown in a
 * worker of its own, and only here: a kept town is drawn from its own recipe.
 */
import { computed, onScopeDispose, toValue, type MaybeRefOrGetter } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { handoffSeed } from "@/mapwright/lib/place/handoff";
import { landOptions } from "@/mapwright/lib/place/inkOptions";
import { metresOfPin } from "@/mapwright/lib/place/pins";
import type { TownHandoff } from "@/mapwright/lib/land/handoff";
import { SHEET_HEIGHT, SHEET_WIDTH } from "@/mapwright/public/ink";
import { createInkClient, type InkClient } from "@/mapwright/public/inkClient";
import { useRowsAbove } from "@/mapwright/public/usePlaceMap";
import { landAbove } from "@/mapwright/public/window";
import type { Location } from "@/types/location.types";

export interface LandAbove extends TownHandoff {
  /** The land place, as the screen names it. */
  host: string;
  /** The seed a town first rolled here takes. */
  seed: number;
}

export function useTownHandoff(place: MaybeRefOrGetter<Location | null | undefined>) {
  const above = useRowsAbove(place);
  const host = computed(() => {
    const of = toValue(place);
    return of && above.rows.value ? landAbove(of, new Map(above.rows.value.map((row) => [row.id, row]))) : null;
  });
  const spot = computed(() => {
    const of = toValue(place);
    const on = host.value;
    if (!of || !on) return null;
    const pin = on.place.map_pins.find((p) => p.child_location_id === of.id);
    return { at: pin ? metresOfPin(pin, on.view) : null, name: of.name };
  });

  let client: InkClient | null = null;
  onScopeDispose(() => client?.dispose());

  const { data, isPending, error } = useQuery({
    queryKey: computed(() => ["mapwright-handoff", host.value?.id ?? null, JSON.stringify(host.value?.recipe.land ?? null), JSON.stringify(spot.value)]),
    queryFn: async () => {
      const on = host.value;
      const at = spot.value;
      if (!on || !at) return null;
      client ??= createInkClient();
      const answer = await client.renderLand({
        recipe: on.recipe.land,
        options: landOptions(on.recipe, { units: "metres", name: on.place.name }),
        size: { width: SHEET_WIDTH, height: SHEET_HEIGHT },
        pixelRatio: 1,
        view: null,
        output: "handoff",
        spot: at,
      });
      return answer.handoff ?? null;
    },
    enabled: () => !!host.value,
    staleTime: Infinity,
    retry: false,
  });

  const handoff = computed<LandAbove | null>(() => {
    const of = toValue(place);
    const on = host.value;
    if (!of || !on || !data.value) return null;
    // Query data is a reactive proxy, and this goes on into the recipe the ink worker is posted: copy it out.
    const read = JSON.parse(JSON.stringify(data.value)) as TownHandoff;
    return { ...read, host: on.place.name, seed: handoffSeed(on.recipe.land.seed, of.id) };
  });
  const pending = computed(() => above.pending.value || (!!host.value && isPending.value));
  return { handoff, pending, error: computed(() => above.error.value ?? error.value) };
}
