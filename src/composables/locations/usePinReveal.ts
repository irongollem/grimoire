/**
 * What a pin on the DM's map says about players (#1460): whether the party has been shown its place, and whether the
 * map picture players see already names it. DM screens only: it reads the rows' audience and recipe.
 */
import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { LOCATIONS_QUERY_KEY, useLocation } from "@/composables/locations/useLocations";
import { supabase } from "@/lib/supabase";
import { nameKey } from "@/mapwright/public/nameKey";
import { printedNames } from "@/mapwright/public/printedNames";

async function readPinned(id: string) {
  const { data, error } = await supabase.from("locations").select("name, audience").eq("id", id).single();
  if (error) throw error;
  return data;
}

export function usePinReveal(childId: MaybeRefOrGetter<string>, mapId: MaybeRefOrGetter<string | null>) {
  const { data: child } = useQuery({
    // Under the locations key, so revealing or renaming the place updates what is said.
    queryKey: computed(() => [LOCATIONS_QUERY_KEY, "pin-reveal", toValue(childId)] as const),
    queryFn: () => readPinned(toValue(childId)),
  });
  const unrevealed = computed(() => !!child.value && child.value.audience !== "party");

  const { data: map } = useLocation(() => (unrevealed.value ? toValue(mapId) : null));
  const { data: printed } = useQuery({
    // By what the names are read from, so a map kept again is read again. A record answers at once; an older
    // picture is laid out in the worker, once.
    queryKey: computed(() => ["mapwright-printed-names", map.value?.id, map.value?.map_recipe, map.value?.name] as const),
    queryFn: () => printedNames(map.value!),
    enabled: () => unrevealed.value && !!map.value?.map_url,
    staleTime: Infinity,
  });
  const printedOnMap = computed(() => {
    const name = child.value?.name;
    return unrevealed.value && !!name && !!printed.value?.some((text) => nameKey(text) === nameKey(name));
  });

  return { unrevealed, printedOnMap };
}
