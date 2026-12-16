/**
 * The NPC card's name die (#1449): one name from the culture the card's own picks lead to, free and with no model. The
 * card's Species and Where they stand stand in for the Name card's picks, through the same resolver
 * (`automaticCulture`: the place's pin chain, then the species' culture, then the biome and era grid), and the era is
 * the Familiar's own. Read only where this is called (the card's Name row), never at boot.
 */
import { computed } from "vue";
import { useNameContext } from "@/composables/names/useNameContext";
import { useNameCultures } from "@/composables/names/useNameCultures";
import { biomeOfPlace, type Biome } from "@/lib/names/biome";
import type { Era } from "@/lib/names/eras";
import { automaticCulture } from "@/lib/names/automatic";
import { buildNames } from "@/lib/names/meaningful";
import { pinsFromPlaceChain, type CulturePin } from "@/lib/names/resolve";
import type { NameCulture } from "@/lib/names/types";
import { useAskUiStore } from "@/stores/ui/ask";

export const NAME_DIE_OFF = "Switch on Grimoire Names to roll a name";

/** One full name (a two-word pattern wherever the culture has one) built from the culture the picks lead to, avoiding names in the campaign; null when no culture can build one. */
export function drawName(input: {
  pins: readonly CulturePin[];
  speciesCultureId: string | null;
  biome: Biome | null;
  era: Era;
  cultureById: (id: string) => NameCulture | null;
  all: readonly NameCulture[];
  avoid: ReadonlySet<string>;
  seed: number;
}): { name: string; cultureId: string } | null {
  const { culture } = automaticCulture(input);
  if (culture === null) return null;
  const built = buildNames(culture, { kind: "full", count: 1, seed: input.seed, avoid: input.avoid })[0];
  return built === undefined ? null : { name: built.text, cultureId: culture.id };
}

export function useNameDie(inputs: () => Readonly<Record<string, unknown>>) {
  const cultures = useNameCultures();
  const context = useNameContext();
  const ui = useAskUiStore();

  const place = computed(() => {
    const id = inputs().location_id;
    return typeof id === "string" ? (context.placesById.value.get(id) ?? null) : null;
  });
  const speciesCultureId = computed(() => {
    const race = inputs().race;
    if (typeof race !== "string") return null;
    const word = race.trim().toLowerCase();
    // `race` is free text on the NPC (no species id), so a label match is unavoidable; `speciesOptions` is one row per
    // name with the campaign's own row first, so a tie between a homebrew and a library species picks the campaign's.
    return context.speciesOptions.value.find((s) => s.label.toLowerCase() === word)?.cultureId ?? null;
  });

  /** Why the die cannot roll, or null when it can. */
  const off = computed<string | null>(() => {
    if (cultures.failed.value || context.failed.value) return "Names could not be read. Try again.";
    if (!cultures.loaded.value || context.loading.value) return "Reading this campaign's names…";
    return cultures.cultures.value.length === 0 ? NAME_DIE_OFF : null;
  });

  /** One name for the card's current Species and place; null when the die is off. */
  function roll(): string | null {
    if (off.value !== null) return null;
    const found = place.value;
    const drawn = drawName({
      pins: found ? pinsFromPlaceChain(found, context.placesById.value) : [],
      speciesCultureId: speciesCultureId.value,
      biome: found ? biomeOfPlace({ terrain: found.terrain, climate: found.climate, locationType: found.location_type }) : null,
      era: ui.nameEra,
      cultureById: cultures.cultureById,
      all: cultures.cultures.value,
      avoid: context.avoid.value,
      seed: Math.floor(Math.random() * 0x7fffffff),
    });
    return drawn?.name ?? null;
  }

  return { off, roll };
}
