/*
 * Resolves ONE `entityEmbed` for a PLAYER reader (#970), through the
 * player-gated projections only. This is the player-side counterpart of
 * useEntityEmbedData, which reads the DM's tables unscoped and must never run
 * for a player (RLS blocks it, and its output carries the true name).
 *
 * Same shape as useMentionName: the entity type is read once, at setup (an
 * embed node's type never changes after insertion), and only that type's
 * composable is called, so a spell embed starts no NPC or monster query.
 * `html: null` means the reader may not see it and the caller renders nothing.
 *
 * The projections are keyed on the ACTIVE campaign, so an embed whose handout
 * belongs to another campaign than the one the player has open resolves to
 * nothing rather than to whatever happens to share an id.
 */
import { computed, ref, type ComputedRef } from "vue";
import { useQueries } from "@tanstack/vue-query";
import { useCampaignStore } from "@/stores/campaign";
import { useSharedNpcs } from "@/composables/npcs/useNpcs";
import { useSharedLocations } from "@/composables/locations/useLocations";
import { usePlayerMonstersByIds } from "@/composables/monsters/usePlayerMonstersByIds";
import { usePlayerDiscoveries } from "@/composables/encounters/useDiscoveredMonsters";
import { usePlayerItemProjection } from "@/composables/items/useItems";
import { useStoredItemRefs } from "@/composables/items/useStoredItemRefs";
import { usePlayerVisibleQuests } from "@/composables/quests/useQuests";
import { useLibrarySpell } from "@/composables/spells/useSpells";
import { usePlayerDeities } from "@/composables/deities/useDeities";
import { usePlayerVisibleFactions } from "@/composables/factions/useFactions";
import { useSpecies } from "@/composables/rules/useSpecies";
import { useCustomSubclass } from "@/composables/rules/useCustomSubclasses";
import { useFeaturesByIds } from "@/composables/rules/useFeatures";
import { speciesTraitIds } from "@/rules/speciesTraits";
import { fetchResolvedSpell, resolvedSpellKey } from "@/composables/spells/useSpells";
import { isUuid } from "@/lib/library/contentIdentity";
import { usePlayerCanon } from "@/composables/canon/usePlayerCanon";
import { useCalendarStore } from "@/stores/calendar";
import {
  playerDeityHtml,
  playerFactionHtml,
  playerSpeciesHtml,
  playerSubclassHtml,
  playerCanonHtml,
  playerItemHtml,
  playerLocationHtml,
  playerMonsterHtml,
  playerNpcHtml,
  playerQuestHtml,
  playerSpellHtml,
} from "@/scriptorium/lib/playerEmbedHtml";
import type { EntityEmbedType } from "@/lib/tiptap/nodeViewTypes";
import type { ScriptoriumTheme } from "@/scriptorium/public/types";

export interface PlayerEntityEmbed {
  html: ComputedRef<string | null>;
  isLoading: ComputedRef<boolean>;
}

type Source = { html: ComputedRef<string | null>; isLoading: ComputedRef<boolean> };

function useNpcEmbed(id: string): Source {
  const { data, isLoading } = useSharedNpcs();
  return {
    html: computed(() => {
      const npc = data.value?.find((n) => n.id === id);
      return npc ? playerNpcHtml(npc) : null;
    }),
    isLoading: computed(() => isLoading.value),
  };
}

function useLocationEmbed(id: string): Source {
  const { data, isLoading } = useSharedLocations();
  return {
    html: computed(() => {
      const location = data.value?.find((l) => l.id === id);
      return location ? playerLocationHtml(location) : null;
    }),
    isLoading: computed(() => isLoading.value),
  };
}

function useMonsterEmbed(id: string, theme: () => ScriptoriumTheme): Source {
  const { data: discoveries, isLoading: discoveriesLoading } = usePlayerDiscoveries();
  // Not discovered means not asked for: the one id is read only once the player has met it.
  const met = computed(() => !!discoveries.value?.some((d) => d.monster_id === id || d.library_monster_id === id));
  const { data: monsters, isLoading: monstersLoading } = usePlayerMonstersByIds(() => (met.value ? [id] : []));
  return {
    html: computed(() => {
      // Not discovered means not there: the library list alone proves nothing.
      const discovery = discoveries.value?.find((d) => d.monster_id === id || d.library_monster_id === id);
      if (!discovery) return null;
      const monster = monsters.value.get(id);
      return monster ? playerMonsterHtml(monster, discovery.reveal_stats, theme()) : null;
    }),
    isLoading: computed(() => monstersLoading.value || discoveriesLoading.value),
  };
}

function useItemEmbed(id: string): Source {
  // One id: the projection holds the player's custom items, a library id is read by id (#972).
  const { data: projection, isLoading: projectionLoading } = usePlayerItemProjection();
  const { find, isLoading } = useStoredItemRefs(() => [id], projection);
  return {
    html: computed(() => {
      const item = find(id);
      return item ? playerItemHtml(item) : null;
    }),
    isLoading: computed(() => projectionLoading.value || isLoading.value),
  };
}

function useQuestEmbed(id: string): Source {
  const { data, isLoading } = usePlayerVisibleQuests();
  return {
    html: computed(() => {
      const quest = data.value?.find((q) => q.id === id);
      return quest ? playerQuestHtml(quest) : null;
    }),
    isLoading: computed(() => isLoading.value),
  };
}

/** A shared-library spell is public rules text. A DM's own spell (a uuid) sits
 *  in a table a player cannot read, so it is simply absent. */
function useSpellEmbed(id: string): Source {
  const spellId = ref(isUuid(id) ? "" : id);
  const { data, isLoading } = useLibrarySpell(spellId);
  return {
    html: computed(() => (data.value ? playerSpellHtml(data.value) : null)),
    isLoading: computed(() => !!spellId.value && isLoading.value),
  };
}

/** The deities list is `get_player_deities`: only the rows shared with the reading
 *  character, so an id absent from it is simply not there. */
function useDeityEmbed(id: string): Source {
  const { data, isLoading } = usePlayerDeities();
  return {
    html: computed(() => {
      const deity = data.value?.find((d) => d.id === id);
      return deity ? playerDeityHtml(deity) : null;
    }),
    isLoading: computed(() => isLoading.value),
  };
}

/** Players cannot select `factions`; the projection holds what they may read,
 *  with DM secret blocks already stripped. */
function useFactionEmbed(id: string): Source {
  const { data, isLoading } = usePlayerVisibleFactions();
  return {
    html: computed(() => {
      const faction = data.value?.find((f) => f.id === id);
      return faction ? playerFactionHtml(faction) : null;
    }),
    isLoading: computed(() => isLoading.value),
  };
}

/** Rules text a campaign member can read; a row RLS withholds errors out and
 *  reads as absent. */
function useSpeciesEmbed(id: string): Source {
  const speciesId = ref(id);
  const { data, isLoading } = useSpecies(speciesId);
  const traitIds = computed(() => (data.value ? speciesTraitIds(data.value) : []));
  const { data: traits, isLoading: traitsLoading } = useFeaturesByIds(traitIds);
  return {
    html: computed(() => {
      if (!data.value) return null;
      // Never a species without its traits: wait for them rather than print a stub.
      const rows = traitIds.value.length > 0 ? traits.value : [];
      return rows ? playerSpeciesHtml(data.value, new Map(rows.map((row) => [row.id, row]))) : null;
    }),
    isLoading: computed(() => isLoading.value || (traitIds.value.length > 0 && traitsLoading.value)),
  };
}

/** A subclass, its features by id, and the names of the spells it grants. A
 *  spell the player cannot read (a DM's custom row) is left out of the names. */
function useSubclassEmbed(id: string): Source {
  const subclassId = ref(id);
  const { data: subclass, isLoading: subclassLoading } = useCustomSubclass(subclassId);
  const featureIds = computed(() => (subclass.value ? Object.values(subclass.value.features).flat() : []));
  const { data: features, isLoading: featuresLoading } = useFeaturesByIds(featureIds);
  const spellIds = computed(() => (subclass.value ? [...new Set(Object.values(subclass.value.granted_spells).flat())] : []));
  const spells = useQueries({
    queries: computed(() =>
      spellIds.value.map((spellId) => ({
        queryKey: resolvedSpellKey(spellId),
        queryFn: () => fetchResolvedSpell(spellId),
        retry: false,
      })),
    ),
  });
  return {
    html: computed(() => {
      if (!subclass.value) return null;
      // Never a subclass without its features: wait for them rather than print a stub.
      const featureRows = featureIds.value.length > 0 ? features.value : [];
      if (!featureRows) return null;
      const spellNames: Record<string, string> = {};
      spellIds.value.forEach((spellId, i) => {
        const spell = spells.value[i]?.data?.spell;
        if (spell) spellNames[spellId] = spell.name;
      });
      return playerSubclassHtml(subclass.value, featureRows, spellNames);
    }),
    isLoading: computed(
      () =>
        subclassLoading.value ||
        (featureIds.value.length > 0 && featuresLoading.value) ||
        spells.value.some((q) => q.isLoading),
    ),
  };
}

/** The player's own read of the canon (`get_player_canon`), which holds only what their audience reaches. A secret, a
 *  force, a question or the premise is never in it, so those embeds are absent: hidden things do not exist for a player. */
function useCanonEmbed(id: string): Source {
  const { world, isLoading } = usePlayerCanon();
  const calendar = useCalendarStore();
  return {
    html: computed(() =>
      world.value
        ? playerCanonHtml(world.value, id, (year, month, day) => calendar.adapter.formatDate(year, month, day, null))
        : null,
    ),
    isLoading: computed(() => isLoading.value),
  };
}

export function usePlayerEntityEmbed(
  type: EntityEmbedType,
  id: string,
  campaignId: string,
  theme: () => ScriptoriumTheme,
): PlayerEntityEmbed {
  const campaign = useCampaignStore();
  let source: Source;
  switch (type) {
    case "npc":
      source = useNpcEmbed(id);
      break;
    case "location":
      source = useLocationEmbed(id);
      break;
    case "monster":
      source = useMonsterEmbed(id, theme);
      break;
    case "item":
      source = useItemEmbed(id);
      break;
    case "quest":
      source = useQuestEmbed(id);
      break;
    case "spell":
      source = useSpellEmbed(id);
      break;
    case "deity":
      source = useDeityEmbed(id);
      break;
    case "faction":
      source = useFactionEmbed(id);
      break;
    case "species":
      source = useSpeciesEmbed(id);
      break;
    case "subclass":
      source = useSubclassEmbed(id);
      break;
    case "canon":
      source = useCanonEmbed(id);
      break;
  }
  const inCampaign = computed(() => campaign.activeCampaignId === campaignId);
  return {
    html: computed(() => (inCampaign.value ? source.html.value : null)),
    isLoading: source.isLoading,
  };
}
