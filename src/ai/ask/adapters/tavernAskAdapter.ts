/**
 * Ask Grimoire (#1449 round 4b): the Tavern's and the Shop's Roll route. `usePlaceRollAdapter(kind)` is the one adapter
 * both use (`shopAskAdapter.ts` only names the kind). Neither has an AI route on its card: they are roll-only
 * (`AskRollAdapter`: no `run`, so no gilt button), and the page's Location Generator stays the place to ask a model for a place.
 *
 * What is rolled and how it is written is `placeRoll.ts`; this file reads the campaign (the tables, the people and places
 * the names must not repeat, the item index the shop's stock resolves in) and saves. Create makes, in this order, the place
 * (type tavern, or store, under the card's "Inside"), the keeper (a new NPC standing in it, or the NPC the card named) and
 * the shop's stock rows. The place is the point: a keeper or stock that fails is a failed part of a place that is saved.
 * No provenance on any of it (ruling Q3). The place is saved as `useGenerateLocation` saves one, in the fields they share.
 */
import { computed, ref } from "vue";
import type { AskProposal } from "@edge-shared/agent/askContract";
import type { AskChoices, AskQuote, AskQuoteLine, AskAiRoute, AskRollAdapter, AskRunPart, AskRunResult } from "@/lib/ask/askAdapter";
import type { RollOutcome, RolledPart } from "@/lib/ask/askRoll";
import { askChoice, failedRun } from "@/ai/ask/adapters/askAdapterKit";
import { askString, readAskInputs } from "@/ai/ask/askInputs";
import { untilReady } from "@/ai/ask/rollers/untilReady";
import { PLACE_TITLE, rollPlace, stockIndex, type PlaceRollKind, type PlacePlan } from "@/ai/ask/adapters/placeRoll";
import { npcRollNames, rolledNpcInsert } from "@/ai/ask/adapters/npcRoll";
import { useCampaignStore } from "@/stores/campaign";
import { useAskUiStore } from "@/stores/ui/ask";
import { useAllLocations, useCreateLocation, useUpdateLocation } from "@/composables/locations/useLocations";
import { useCreateNpcInCampaign, useNpcs } from "@/composables/npcs/useNpcs";
import { useAllFactions } from "@/composables/factions/useFactions";
import { useAddStoreItems } from "@/composables/items/useStoreItems";
import { useItemIndex } from "@/composables/items/useItemIndex";
import { useFamiliarTables } from "@/composables/ask/useFamiliarTables";
import { useCampaignPeoples } from "@/composables/canon/useCampaignPeoples";
import { useCampaignSpecies } from "@/composables/rules/useSpecies";
import { speciesOptionsFrom } from "@/composables/names/useNameContext";
import { cultureFromTable } from "@/composables/names/useNameCultures";
import { itemRefColumns } from "@/lib/itemRef";
import { placeRoute } from "@/lib/locations/placeRoute";
import { toTiptapJson } from "@/lib/tiptap/markdownToTiptap";
import { isQuotaExceeded } from "@/lib/quotaError";
import { LOCATION_TYPE_LABELS, type LocationType } from "@/types/location.types";

export type { PlaceRollKind } from "@/ai/ask/adapters/placeRoll";

/** What each card makes: the kind of place it is, and what it is called in a sentence. */
const KINDS: Record<PlaceRollKind, { type: LocationType; noun: string; action: string }> = {
  tavern: { type: "tavern", noun: "Tavern", action: "Create tavern" },
  shop: { type: "store", noun: "Shop", action: "Create shop" },
};

export function usePlaceRollAdapter(kind: PlaceRollKind): AskRollAdapter {
  const campaign = useCampaignStore();
  const askUi = useAskUiStore();
  const { mutateAsync: createLocation } = useCreateLocation();
  const { mutateAsync: updateLocation } = useUpdateLocation();
  const { mutateAsync: createNpc } = useCreateNpcInCampaign();
  const { mutateAsync: addStoreItems } = useAddStoreItems();
  const { peoples } = useCampaignPeoples();
  const species = useCampaignSpecies();

  // Read only once a proposal or a roll asks: this adapter lives as long as the panel, which is mounted on every page.
  const tablesWanted = ref(false);
  const tables = useFamiliarTables(() => tablesWanted.value);
  const cultures = computed(() => [...tables.own.value, ...tables.library.value].flatMap((table) => cultureFromTable(table) ?? []));
  const lookupsWanted = ref(false);
  const { data: locations } = useAllLocations(() => lookupsWanted.value);
  const { data: factions } = useAllFactions(() => lookupsWanted.value);
  const peopleWanted = ref(false);
  const { data: npcs } = useNpcs(() => peopleWanted.value);
  const itemsWanted = ref(false);
  const { data: itemIndex, isLoading: itemsLoading } = useItemIndex(() => ({ enabled: itemsWanted.value }));
  const lookupsLoading = computed(() => lookupsWanted.value && (locations.value === undefined || factions.value === undefined));
  const peopleLoading = computed(() => peopleWanted.value && npcs.value === undefined);

  function understand(proposal: AskProposal) {
    const inputs = readAskInputs(kind, proposal.inputs);
    const parentId = askString(inputs, "parent_id");
    const keeperId = askString(inputs, "keeper_npc_id");
    if (parentId !== null) lookupsWanted.value = true;
    if (keeperId !== null) peopleWanted.value = true;
    const parent = parentId === null ? null : locations.value?.find((l) => l.id === parentId) ?? null;
    const keeper = keeperId === null ? null : npcs.value?.find((n) => n.id === keeperId) ?? null;
    return { parent, keeper: keeper ? { id: keeper.id, name: keeper.name } : null };
  }

  function quote(proposal: AskProposal, choices?: AskChoices): AskQuote {
    const read = understand(proposal);
    const lines: AskQuoteLine[] = [{ label: "Kind", value: LOCATION_TYPE_LABELS[KINDS[kind].type], credits: null }];
    if (read.parent) lines.push({ label: "Inside", value: read.parent.name, credits: null, choice: askChoice(choices, "parent_id", true) });
    if (read.keeper) lines.push({ label: "Kept by", value: read.keeper.name, credits: null, choice: askChoice(choices, "keeper_npc_id", true) });
    const block = lookupsLoading.value
      ? { reason: "missing" as const, message: "Still reading this campaign's places." }
      : peopleLoading.value ? { reason: "missing" as const, message: "Still reading this campaign's NPCs." } : null;
    return { lines, total: 0, block };
  }

  async function roll(proposal: AskProposal, choices: AskChoices | undefined, seed: number): Promise<RollOutcome> {
    const { noun } = KINDS[kind];
    const campaignId = campaign.activeCampaignId;
    if (!campaignId) return { ok: false, result: failedRun(noun, "No active campaign selected.") };
    // The names already in the campaign are skipped, so the people, places and factions are read whatever the card names.
    tablesWanted.value = true;
    lookupsWanted.value = true;
    peopleWanted.value = true;
    itemsWanted.value = kind === "shop";
    understand(proposal);
    const settled = await untilReady(
      () => tables.ready.value && !lookupsLoading.value && !peopleLoading.value && (kind === "tavern" || (!itemsLoading.value && itemIndex.value !== undefined)),
      () => tables.failed.value,
    );
    if (!settled) return { ok: false, result: failedRun(noun, "The tables could not be read. Try again.") };
    const read = understand(proposal);
    const parent = askChoice(choices, "parent_id", true).on ? read.parent : null;
    const keeper = askChoice(choices, "keeper_npc_id", true).on ? read.keeper : null;

    const rolled = rollPlace(kind, {
      find: tables.resolve,
      keeper,
      itemFor: stockIndex(itemIndex.value ?? []),
      npc: {
        find: tables.resolve,
        peoples: peoples.value,
        names: npcRollNames({
          cultures: cultures.value,
          speciesCultures: speciesOptionsFrom(species.data.value).map((s) => ({ label: s.label, cultureId: s.cultureId })),
          era: askUi.nameEra,
          place: parent,
          places: locations.value ?? [],
          taken: [...(npcs.value ?? []), ...(locations.value ?? []), ...(factions.value ?? [])],
        }),
      },
    }, seed);
    if (!rolled.ok) return "needsBook" in rolled ? { ok: false, needsBook: rolled.needsBook } : { ok: false, result: failedRun(noun, rolled.error) };

    async function create(parts: readonly RolledPart[]): Promise<AskRunResult> {
      const plan = rolled.ok ? rolled.plan(parts) : null;
      if (plan === null || plan.name === "") return failedRun(noun, "Give it a name first.");
      return savePlace(plan, { campaignId: campaignId!, parentId: parent?.id ?? null });
    }

    return {
      ok: true,
      draft: {
        action: KINDS[kind].action,
        noun: noun.toLowerCase(),
        titleKey: null,
        titleTemplate: PLACE_TITLE[kind],
        parts: rolled.parts,
        reroll: rolled.reroll,
        create,
        // At Everything the rolled rows become the Location card's concept: the place card is the AI route of both.
        fleshOut: (parts) => {
          const plan = rolled.ok ? rolled.plan(parts) : null;
          const concept = [plan?.name ?? "", plan?.description ?? ""].filter((line) => line !== "").join(". ");
          return { generator: "location", concept, inputs: { location_type: KINDS[kind].type, ...(parent === null ? {} : { parent_id: parent.id }), ...(keeper === null ? {} : { keeper_npc_id: keeper.id }) } };
        },
      },
    };
  }

  async function savePlace(plan: PlacePlan, where: { campaignId: string; parentId: string | null }): Promise<AskRunResult> {
    const { type, noun } = KINDS[kind];
    const existingKeeper = plan.keeper.kind === "existing" ? plan.keeper.id : null;
    let place;
    try {
      place = await createLocation({
        name: plan.name,
        location_type: type,
        description: plan.description === "" ? null : toTiptapJson(plan.description),
        player_summary: null,
        tags: [],
        notes: null,
        era_start: null,
        era_end: null,
        parent_id: where.parentId,
        image_url: null,
        map_url: null,
        map_pins: [],
        is_map_shared: false,
        audience: "nobody",
        audience_members: [],
        is_description_shared: false,
        is_npcs_shared: false,
        is_inventory_shared: false,
        npc_owner_id: existingKeeper,
        related_location_ids: [],
        source_map_id: null,
        is_battle_map: false,
        grid_calibration: null,
        // A rolled place is the DM's own table's work, not a model's: no provenance (ruling Q3).
        ai_provenance: null,
      });
    } catch (e) {
      const message = isQuotaExceeded(e)
        ? "You have reached your limit of places on this plan."
        : e instanceof Error ? e.message : `The ${noun.toLowerCase()} could not be saved.`;
      return failedRun(noun, message);
    }

    const parts: AskRunPart[] = [{ label: noun, ok: true, credits: 0 }];
    if (plan.keeper.kind === "new") {
      let keeperId: string | null = null;
      try {
        keeperId = (await createNpc(rolledNpcInsert(plan.keeper.row, where.campaignId, { location_id: place.id }))).id;
      } catch (e) {
        const message = isQuotaExceeded(e) ? "You have reached your limit of NPCs on this plan." : e instanceof Error ? e.message : "The keeper could not be saved.";
        parts.push({ label: "Keeper", ok: false, credits: 0, error: `${noun} saved without its keeper: ${message}` });
      }
      if (keeperId !== null) {
        try {
          await updateLocation({ id: place.id, update: { npc_owner_id: keeperId } });
          parts.push({ label: `Keeper: ${plan.keeper.row.name}`, ok: true, credits: 0 });
        } catch (e) {
          // The person exists and stands in the place; only the link that makes them its keeper is missing.
          parts.push({ label: `Keeper: ${plan.keeper.row.name}`, ok: false, credits: 0, error: `Keeper saved but not linked to the ${noun.toLowerCase()}: ${e instanceof Error ? e.message : "the link could not be saved."}` });
        }
      }
    } else if (plan.keeper.kind === "existing") {
      parts.push({ label: "Keeper", ok: true, credits: 0 });
    }
    if (kind === "shop") {
      if (plan.stock.length === 0) {
        parts.push({ label: "Stock: none yet, add some from the shop's page", ok: true, credits: 0 });
      } else {
        try {
          await addStoreItems(plan.stock.map((item) => ({ location_id: place.id, ...itemRefColumns(item.id) })));
          parts.push({ label: `Stock: ${plan.stock.map((item) => item.name).join(", ")}`, ok: true, credits: 0 });
        } catch (e) {
          parts.push({ label: "Stock", ok: false, credits: 0, error: `${noun} saved without its stock: ${e instanceof Error ? e.message : "the stock could not be saved."}` });
        }
      }
    }
    return { record: { type: "location", id: place.id, name: plan.name }, route: placeRoute(place.id), parts };
  }

  // The second route: the Location card, with this card's own inputs (nothing was rolled).
  const aiRoute: AskAiRoute = {
    generator: "location",
    handOff: (proposal) => {
      const inputs = readAskInputs(kind, proposal.inputs);
      const parentId = askString(inputs, "parent_id");
      const keeperId = askString(inputs, "keeper_npc_id");
      return { inputs: { location_type: KINDS[kind].type, ...(parentId === null ? {} : { parent_id: parentId }), ...(keeperId === null ? {} : { keeper_npc_id: keeperId }) } };
    },
  };

  return { id: kind, quote, roll, aiRoute };
}

export default function useTavernAskAdapter(): AskRollAdapter {
  return usePlaceRollAdapter("tavern");
}
