import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useCampaignHabitats } from "@/composables/canon/useCampaignHabitats";
import { useCampaignSpecies } from "@/composables/canon/useCampaignSpecies";
import { usePlacedTables } from "@/composables/canon/usePlacedTables";
import { useAllLocations } from "@/composables/locations/useLocations";
import { habitatSummary } from "@/lib/canon/habitatRows";
import { encounterSourceForPlace, habitatForPlace } from "@/lib/canon/habitats";

/**
 * The habitat a place lies in and the encounter table that comes before it (#1255 item 31).
 * Read by the block that shows them and by the drawer that heads it (design 13, frame 24).
 */
export function usePlaceHabitat(placeId: MaybeRefOrGetter<string>) {
  const { data: locations } = useAllLocations();
  const { habitats, places, habitatSpecies, life } = useCampaignHabitats();
  const { species, forms } = useCampaignSpecies();
  const placedTables = usePlacedTables();

  const parents = computed(() => new Map((locations.value ?? []).map((l) => [l.id, l.parent_id])));
  const parentOf = (id: string) => parents.value.get(id) ?? null;

  const ownTable = computed(() => {
    const source = encounterSourceForPlace(toValue(placeId), parentOf, placedTables.value, places.value);
    return source?.from === "table" ? source.tables.map((t) => t.name).join(", ") : null;
  });

  const match = computed<{ name: string; through: string | null; summary: string } | null>(() => {
    const id = toValue(placeId);
    const found = habitatForPlace(id, parentOf, places.value);
    if (found === null) return null;
    const habitat = habitats.value.find((h) => h.id === found.habitatId);
    if (habitat === undefined) return null;
    const through = found.throughPlaceId === id ? null : (locations.value?.find((l) => l.id === found.throughPlaceId)?.name ?? null);
    return {
      name: habitat.name,
      through,
      summary: habitatSummary({ habitat, habitatSpecies: habitatSpecies.value, life: life.value, species: species.value, forms: forms.value }),
    };
  });

  return { match, ownTable };
}
