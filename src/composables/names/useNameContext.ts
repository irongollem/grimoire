/**
 * What the page the DM is on tells a Name card (#1449): the place (and the pins up its chain), the faction, the biome the
 * place reads as, the species to pick from, the names already in the campaign (to avoid, and to learn from), and the
 * scope a learned chain would train on by default. A place page gives its place, a faction page its faction, an NPC
 * page the place that person is in. Read only where this is called (the Name card), never at boot.
 *
 * A player reads none of the DM's places, people or factions (no pin, no biome from a place, nothing to learn from):
 * only the species, starting on the one chosen in the open character form.
 */
import { computed } from "vue";
import { useRoute } from "vue-router";
import { askContextFor } from "@/composables/ask/askContext";
import { useAllFactions, useFactionNpcs } from "@/composables/factions/useFactions";
import { useAllLocations } from "@/composables/locations/useLocations";
import { useNpcs } from "@/composables/npcs/useNpcs";
import { useCampaignSpecies } from "@/composables/rules/useSpecies";
import { biomeOfPlace, type Biome } from "@/lib/names/biome";
import { pinsFromPlaceChain, type CulturePin } from "@/lib/names/resolve";
import { useAuthStore } from "@/stores/auth";
import { CHARACTER_NAME_FORM, useAskFormFillStore, type CharacterNameContext } from "@/stores/ui/askFormFill";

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

/** The species picker's rows and the free-text match, built from the rows by id (pure, so it is tested without the queries). */
export interface SpeciesRow {
  id: string;
  name: string;
  campaign_id: string | null;
  name_culture_id?: string | null;
}

/**
 * The species a DM may pick: one row per name (the campaign's own row beats the library's on a tie, so a homebrew
 * "Human" with a pinned culture is the one offered), keyed by id. The free "Human" option stays only when no row of
 * that name exists, so people of no named species still have a pick.
 */
export function speciesOptionsFrom(rows: readonly SpeciesRow[]): NameSpecies[] {
  const byName = new Map<string, SpeciesRow>();
  for (const s of [...rows].sort((a, b) => Number(b.campaign_id !== null) - Number(a.campaign_id !== null))) {
    const key = s.name.trim().toLowerCase();
    if (key !== "" && !byName.has(key)) byName.set(key, s);
  }
  const options = [...byName.values()]
    .map((s) => ({ value: s.id, label: s.name, cultureId: s.name_culture_id ?? null }))
    .sort((a, b) => a.label.localeCompare(b.label));
  return byName.has(HUMAN) ? options : [{ value: HUMAN, label: "Human", cultureId: null }, ...options];
}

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
  const record = computed(() => askContextFor({ path: route.path, query: route.query }).record ?? null);

  // The Atlas's own list: it carries the pin (`name_culture_id`), the biome fields and the tree, so no read of its own.
  const auth = useAuthStore();
  const forms = useAskFormFillStore();
  const dm = () => !auth.isPlayer;
  const placesQuery = useAllLocations(dm);
  const npcsQuery = useNpcs(dm);
  const factionsQuery = useAllFactions(dm);
  const species = useCampaignSpecies();

  const places = computed<NamePlace[]>(() => (auth.isPlayer ? [] : (placesQuery.data.value ?? [])).map((p) => ({ ...p, name_culture_id: p.name_culture_id ?? null })));
  const placesById = computed(() => new Map(places.value.map((p) => [p.id, p])));
  const npcs = computed(() => (auth.isPlayer ? [] : (npcsQuery.data.value ?? [])));
  const factions = computed(() => (auth.isPlayer ? [] : (factionsQuery.data.value ?? [])));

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

  const speciesOptions = computed<NameSpecies[]>(() => speciesOptionsFrom(species.data.value));
  /** The species of the character form open on a player's screen, by its row's name: the options hold one row per name. */
  const formSpecies = (): string | undefined => {
    if (!auth.isPlayer) return undefined;
    const id = forms.newest<string, CharacterNameContext>(CHARACTER_NAME_FORM)?.context().speciesId;
    return species.all.value?.find((s) => s.id === id)?.name;
  };
  /** An NPC page starts on the species the person is, a player's on their character's; anything else starts on Human. */
  const defaultSpecies = computed(() => {
    const race = (formSpecies() ?? npc.value?.race)?.trim().toLowerCase();
    // The NPC's `race` is free text, so a label match is the only link there is.
    const named = (label: string) => speciesOptions.value.find((s) => s.label.toLowerCase() === label)?.value;
    return (race ? named(race) : undefined) ?? named(HUMAN) ?? HUMAN;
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
    placesById,
    faction,
    pins,
    biome,
    speciesOptions,
    defaultSpecies,
    avoid,
    defaultScope,
    wholeScope,
    /** Reads still arriving: the card draws its frame and waits rather than building names from half a campaign. */
    // A query a player never starts stays pending for good, so theirs waits on the species alone.
    loading: computed(() => species.isLoading.value || (!auth.isPlayer && (placesQuery.isPending.value || npcsQuery.isPending.value || factionsQuery.isPending.value || (faction.value !== null && members.isPending.value)))),
    failed: computed(() => !auth.isPlayer && (placesQuery.isError.value || npcsQuery.isError.value || factionsQuery.isError.value)),
  };
}
