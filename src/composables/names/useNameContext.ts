/**
 * What the page the DM is on tells a Name card (#1449): the place (and the pins up its chain), the faction, the biome the
 * place reads as, the species to pick from, the names already in the campaign (to avoid, and to learn from), and the
 * scope a learned chain would train on by default. A place page gives its place, a faction page its faction, an NPC
 * page the place that person is in. Read only where this is called (the Name card), never at boot.
 */
import { computed } from "vue";
import { useRoute } from "vue-router";
import { useQuery } from "@tanstack/vue-query";
import { askContextFor } from "@/composables/ask/askContext";
import { campaignScopeFilter, ownerKnownFor } from "@/composables/campaign/campaignLibraryScope";
import { useAllFactions, useFactionNpcs } from "@/composables/factions/useFactions";
import { LOCATIONS_QUERY_KEY } from "@/composables/locations/useLocations";
import { useNpcs } from "@/composables/npcs/useNpcs";
import { useCampaignSpecies } from "@/composables/rules/useSpecies";
import { getCurrentUser, supabase } from "@/lib/supabase";
import { biomeOfPlace, type Biome } from "@/lib/names/biome";
import { pinsFromPlaceChain, type CulturePin } from "@/lib/names/resolve";
import { useCampaignStore } from "@/stores/campaign";

/** The free species a DM may pick even when no row says so: people of no named species are named by the biome and era. */
export const HUMAN = "human";

/** A place as the Name card needs it: its name, where it sits, what it reads as, and the culture it pins. */
export interface NamePlace {
  id: string;
  name: string;
  parent_id: string | null;
  location_type: string | null;
  terrain: string | null;
  climate: string | null;
  name_culture_id: string | null;
}
const PLACE_COLUMNS = "id, name, parent_id, location_type, terrain, climate, name_culture_id";

export interface NameSpecies {
  /** `HUMAN`, or a species row's id. */
  value: string;
  label: string;
  cultureId: string | null;
}

/** The names a chain may learn from by default, and what to call them: "Saltmere", "the Drowned Lantern", "the whole campaign". */
export interface LearnScope {
  label: string;
  names: string[];
}

/** A place and everything under it, by parent links; a cycle in the data stops the walk rather than looping. */
export function subtreeOf(rootId: string, places: readonly NamePlace[]): NamePlace[] {
  const children = new Map<string, NamePlace[]>();
  for (const p of places) if (p.parent_id !== null) children.set(p.parent_id, [...(children.get(p.parent_id) ?? []), p]);
  const byId = new Map(places.map((p) => [p.id, p]));
  const out: NamePlace[] = [];
  const seen = new Set<string>();
  const stack = [rootId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const place = byId.get(id);
    if (place) out.push(place);
    for (const child of children.get(id) ?? []) stack.push(child.id);
  }
  return out;
}

export function useNameContext() {
  const route = useRoute();
  const campaign = useCampaignStore();
  const record = computed(() => askContextFor({ path: route.path, query: route.query }).record ?? null);

  const placesQuery = useQuery({
    queryKey: computed(() => [LOCATIONS_QUERY_KEY, campaign.activeCampaignId, "name-context", campaign.activeCampaign?.user_id ?? null] as const),
    queryFn: async ({ queryKey: [, cid, , ownerId] }): Promise<NamePlace[]> => {
      const user = getCurrentUser();
      if (!user) throw new Error("Places read without a signed-in user");
      const { data, error } = await supabase
        .from("locations")
        .select(PLACE_COLUMNS)
        .or(campaignScopeFilter(cid, user.id, ownerId))
        .overrideTypes<NamePlace[], { merge: false }>();
      if (error) throw error;
      return data;
    },
    enabled: () => ownerKnownFor(campaign.activeCampaign, campaign.activeCampaignId),
    staleTime: 30_000,
  });
  const npcsQuery = useNpcs();
  const factionsQuery = useAllFactions();
  const species = useCampaignSpecies();

  const places = computed(() => placesQuery.data.value ?? []);
  const placesById = computed(() => new Map(places.value.map((p) => [p.id, p])));
  const npcs = computed(() => npcsQuery.data.value ?? []);
  const factions = computed(() => factionsQuery.data.value ?? []);

  const npc = computed(() => (record.value?.type === "npc" ? (npcs.value.find((n) => n.id === record.value?.id) ?? null) : null));
  const faction = computed(() => (record.value?.type === "faction" ? (factions.value.find((f) => f.id === record.value?.id) ?? null) : null));
  /** The place the page is about: a place's own, or the one an NPC is in. */
  const place = computed(() => {
    const id = record.value?.type === "location" ? record.value.id : (npc.value?.location_id ?? null);
    return id === null ? null : (placesById.value.get(id) ?? null);
  });

  /** Nearest first: a faction page's own pin, else the place's and its ancestors'. */
  const pins = computed<CulturePin[]>(() => {
    if (faction.value) return [{ cultureId: faction.value.name_culture_id ?? null, label: faction.value.name }];
    return place.value ? pinsFromPlaceChain(place.value, placesById.value) : [];
  });
  const biome = computed<Biome | null>(() =>
    place.value ? biomeOfPlace({ terrain: place.value.terrain, climate: place.value.climate, locationType: place.value.location_type }) : null,
  );

  const speciesOptions = computed<NameSpecies[]>(() => {
    const seen = new Set<string>([HUMAN]);
    const rows: NameSpecies[] = [];
    for (const s of species.data.value) {
      const key = s.name.trim().toLowerCase();
      if (key === "" || seen.has(key)) continue;
      seen.add(key);
      rows.push({ value: s.id, label: s.name, cultureId: s.name_culture_id ?? null });
    }
    return [{ value: HUMAN, label: "Human", cultureId: null }, ...rows.sort((a, b) => a.label.localeCompare(b.label))];
  });
  /** An NPC page starts on the species the person is; anything else starts on Human. */
  const defaultSpecies = computed(() => {
    const race = npc.value?.race?.trim().toLowerCase();
    return (race ? speciesOptions.value.find((s) => s.label.toLowerCase() === race)?.value : undefined) ?? HUMAN;
  });

  /** Lowercase names of every person, place and faction: a built name that equals one is skipped. */
  const avoid = computed<ReadonlySet<string>>(
    () => new Set([...npcs.value.map((n) => n.name), ...places.value.map((p) => p.name), ...factions.value.map((f) => f.name)].map((n) => n.trim().toLowerCase())),
  );

  const campaignNames = computed(() => [...npcs.value.map((n) => n.name), ...places.value.map((p) => p.name), ...factions.value.map((f) => f.name)]);
  const members = useFactionNpcs(() => faction.value?.id ?? null);
  /** What a learned chain trains on by default: this place and what is in it, this faction's members, else the whole campaign. */
  const defaultScope = computed<LearnScope>(() => {
    if (record.value?.type === "location" && place.value) {
      const tree = subtreeOf(place.value.id, places.value);
      const ids = new Set(tree.map((p) => p.id));
      return {
        label: place.value.name,
        names: [...tree.map((p) => p.name), ...npcs.value.filter((n) => n.location_id !== null && ids.has(n.location_id)).map((n) => n.name)],
      };
    }
    if (faction.value) return { label: faction.value.name, names: (members.data.value ?? []).map((m) => m.npc.name) };
    return { label: "the whole campaign", names: campaignNames.value };
  });
  const wholeScope = computed<LearnScope>(() => ({ label: "the whole campaign", names: campaignNames.value }));

  return {
    place,
    faction,
    pins,
    biome,
    speciesOptions,
    defaultSpecies,
    avoid,
    defaultScope,
    wholeScope,
    /** Reads still arriving: the card draws its frame and waits rather than building names from half a campaign. */
    loading: computed(() => placesQuery.isPending.value || npcsQuery.isPending.value || factionsQuery.isPending.value || species.isLoading.value || (faction.value !== null && members.isPending.value)),
    failed: computed(() => placesQuery.isError.value || npcsQuery.isError.value || factionsQuery.isError.value),
  };
}
