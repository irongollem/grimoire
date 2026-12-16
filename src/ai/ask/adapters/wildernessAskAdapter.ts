/**
 * Ask Grimoire (#1449 round 4b): the wilderness encounter card's Roll route, and only a Roll (no model, no price).
 *
 * The card's inputs are the contract's: `terrain` (the habitat, which beats the place) and `location_id` (the place the
 * encounter is set in, which also supplies the habitat when the card names none). The rolled preview is
 * `wildernessRoll.ts`'s; Create ("Start this as an encounter") saves an `encounters` row through the same step the
 * generated encounters use (`saveStartedEncounter`: the whole active party, default factions), with one combatant line
 * of the linked monster and `ai_provenance` null. A situation with no linked monster in a book the campaign has on offers
 * Copy and the hand-off to the encounter's AI card only.
 */
import { computed, ref } from "vue";
import type { AskProposal } from "@edge-shared/agent/askContract";
import type { AskChoices, AskQuote, AskQuoteLine, AskAiRoute, AskRollAdapter, AskRunResult } from "@/lib/ask/askAdapter";
import type { RollOutcome, RolledPart } from "@/lib/ask/askRoll";
import { askChoice, failedRun, saveFailure } from "@/ai/ask/adapters/askAdapterKit";
import { askString, readAskInputs } from "@/ai/ask/askInputs";
import { copyAction } from "@/ai/ask/rollers/copyAction";
import { untilReady } from "@/ai/ask/rollers/untilReady";
import { fetchConceptualKeys, linkedMonsterIds, resolveLinkedMonster } from "@/ai/ask/adapters/wildernessLinks";
import { BOOK_TABLE } from "@/lib/rollTables/tablesBook";
import { chooseHabitat, encounterPlan, habitatLabel, rollWilderness, wildernessFleshOut, type HabitatPlace } from "@/ai/ask/adapters/wildernessRoll";
import { useFamiliarTables } from "@/composables/ask/useFamiliarTables";
import { useGenerateEncounter } from "@/composables/encounters/useGenerateEncounter";
import { useAllLocations } from "@/composables/locations/useLocations";
import { useMonsterIndex } from "@/composables/monsters/useMonsterIndex";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import { useToast } from "@/composables/useToast";

export default function useWildernessAskAdapter(): AskRollAdapter {
  const toast = useToast();
  const { saveStartedEncounter } = useGenerateEncounter();

  // Read only once a card names a place or a roll asks: this adapter lives as long as the panel, which is on every page.
  const lookupsWanted = ref(false);
  const { data: locations } = useAllLocations(() => lookupsWanted.value);
  const rollWanted = ref(false);
  const tables = useFamiliarTables(() => rollWanted.value);
  const { data: monsters, isLoading: monstersLoading } = useMonsterIndex(() => ({ enabled: rollWanted.value }));
  const { ruleset } = useTableRuleset();
  const lookupsLoading = computed(() => lookupsWanted.value && locations.value === undefined);

  /** What the card says: the place when it is there and kept, and the habitat word. */
  function understand(proposal: AskProposal, choices: AskChoices | undefined) {
    const inputs = readAskInputs("wilderness", proposal.inputs);
    const locationId = askString(inputs, "location_id");
    if (locationId !== null) lookupsWanted.value = true;
    const found = locationId === null ? null : locations.value?.find((l) => l.id === locationId) ?? null;
    const kept = found !== null && askChoice(choices, "location_id", true).on;
    const byId = new Map<string, HabitatPlace>((locations.value ?? []).map((l) => [l.id, l]));
    return { terrain: askString(inputs, "terrain"), place: found, kept, byId, habitat: chooseHabitat(askString(inputs, "terrain"), kept ? found : null, byId) };
  }

  function quote(proposal: AskProposal, choices?: AskChoices): AskQuote {
    const read = understand(proposal, choices);
    const lines: AskQuoteLine[] = [];
    if (read.place) lines.push({ label: "In", value: read.place.name, credits: null, choice: askChoice(choices, "location_id", true) });
    lines.push({ label: "Habitat", value: read.habitat === null ? "Pick one on the card" : habitatLabel(read.habitat.habitat), credits: null });
    return { lines, total: 0, block: null };
  }

  async function roll(proposal: AskProposal, choices: AskChoices | undefined, seed: number): Promise<RollOutcome> {
    rollWanted.value = true;
    understand(proposal, choices);
    const settled = await untilReady(() => tables.ready.value && !lookupsLoading.value && !monstersLoading.value && monsters.value !== undefined, () => tables.failed.value);
    if (!settled) return { ok: false, result: failedRun("Encounter", "The tables could not be read. Try again.") };
    const read = understand(proposal, choices);
    if (read.habitat === null) {
      return { ok: false, result: failedRun("Encounter", "Pick a habitat on the card: this place does not say what land the party is crossing.") };
    }
    const bestiary = monsters.value ?? [];
    // A link names one library row, which a campaign on the other ruleset cannot see: its creature key finds the visible twin.
    let keys: Map<string, string>;
    try {
      keys = await fetchConceptualKeys(linkedMonsterIds(tables.resolve(BOOK_TABLE.wilderness[read.habitat.habitat])?.entries ?? []));
    } catch {
      return { ok: false, result: failedRun("Encounter", "The creatures could not be read. Try again.") };
    }
    const rolled = rollWilderness(
      {
        find: tables.resolve,
        monsterFor: (ref) => resolveLinkedMonster(ref, bestiary, keys, ruleset.value),
      },
      read.habitat.habitat,
      seed,
    );
    if (!rolled.ok) return { ok: false, needsBook: rolled.needsBook };

    const { links, parts: rolledParts, reroll } = rolled;
    const placeId = read.kept && read.place !== null ? read.place.id : null;

    async function create(parts: readonly RolledPart[]): Promise<AskRunResult> {
      const plan = encounterPlan(parts, links, () => crypto.randomUUID());
      if (!plan.ok) return failedRun("Encounter", plan.error);
      try {
        const saved = await saveStartedEncounter({
          name: plan.name,
          description: plan.description,
          combatants: plan.combatants,
          locationId: placeId,
          // A rolled encounter is the DM's table's work, not a model's (ruling Q3).
          provenance: null,
        });
        return { record: { type: "encounter", id: saved.id, name: saved.name }, route: `/encounters/${saved.id}`, parts: [{ label: "Encounter ready", ok: true, credits: 0 }] };
      } catch (e) {
        return failedRun("Encounter", saveFailure(e, "encounters", "The encounter could not be saved."));
      }
    }

    return {
      ok: true,
      draft: {
        action: "Start this as an encounter",
        noun: "encounter",
        titleKey: null,
        titleTemplate: "On the road",
        parts: rolledParts,
        reroll,
        create,
        // An entry with no creature of the Bestiary's offers Copy and Flesh this out, not an encounter.
        canCreate: (current) => {
          const situation = current.find((p) => p.key === "situation")?.value.trim();
          return situation !== undefined && links.monsterOf(situation) !== null;
        },
        actions: [copyAction("situation", toast)],
        fleshOut: (parts) => wildernessFleshOut(parts, placeId),
      },
    };
  }

  // The second route: the Encounter card, on the same place (nothing was rolled).
  const aiRoute: AskAiRoute = {
    generator: "encounter",
    handOff: (proposal) => {
      const locationId = askString(readAskInputs("wilderness", proposal.inputs), "location_id");
      return { inputs: locationId === null ? {} : { location_id: locationId } };
    },
  };

  return { id: "wilderness", quote, roll, aiRoute };
}
