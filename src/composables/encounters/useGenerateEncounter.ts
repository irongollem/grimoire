/**
 * "Generate an encounter with AI, look at it, and save it": the steps the encounter panel used to own inline, now
 * the Familiar's encounter card (#1270). The generation is one step (`generateEncounterDraft`, charged) and the save
 * another (`saveEncounterDraft`, free), so the DM sees the line-up before anything is kept.
 *
 * The model returns monster *names*; they are resolved against the Bestiary into combatants (#337), a name that is not
 * in it is kept as an "Add manually" line in the description instead of a stat-block-less stub, and the encounter
 * starts with the whole active party and the companions who fight.
 *
 * Deliberately narrow, like `useGenerateMonster`: the card owns its quota paywall and its navigation. A failed save
 * throws.
 */
import { ref } from "vue";
import { until } from "@vueuse/core";
import { useCreateEncounter } from "@/composables/encounters/useEncounters";
import { useCompanions } from "@/composables/encounters/useCompanions";
import { useMonsterIndex } from "@/composables/monsters/useMonsterIndex";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useEncounterGeneration, type EncounterGenerationOptions } from "@/ai/useEncounterGeneration";
import { isAnyAiGenerating } from "@/ai/aiGeneratorRegistry";
import type { EncounterAiResult, EncounterCombatantAiResult } from "@/ai/types";
import { resolveGeneratedCombatants, type GeneratedCombatantMatch } from "@/lib/encounters/resolveGeneratedCombatants";
import { takesPartInCombat } from "@/lib/encounters/companionCombat";
import { toTiptapJson } from "@/lib/tiptap/markdownToTiptap";
import { DEFAULT_FACTIONS, type CombatantDef, type Encounter } from "@/types/encounter.types";

/** What the model made and the Bestiary resolved, held for the DM's yes before anything is saved. */
export interface EncounterDraft {
  result: EncounterAiResult;
  matched: GeneratedCombatantMatch[];
  /** Creatures the model named that the Bestiary does not have, listed in the description to add by hand. */
  unmatched: EncounterCombatantAiResult[];
}

/** A draft, or a user-facing reason there is none. */
export type EncounterDraftOutcome = { draft: EncounterDraft; error: null } | { draft: null; error: string };

/** How long a run waits for the Bestiary and the party before it gives up rather than build an empty encounter. */
const DATA_WAIT_MS = 20_000;

/** "Goblin (scout)": a name with the role the model gave it. */
export function unmatchedLabel(entry: EncounterCombatantAiResult): string {
  return entry.role ? `${entry.name} (${entry.role})` : entry.name;
}

/**
 * The encounter's Tiptap-JSON description from the AI's flavour text, plus an "Add manually" line for any combatant
 * the Bestiary lookup missed: the unmatched list is otherwise lost once the panel closes.
 */
export function buildEncounterDescription(result: EncounterAiResult, unmatched: EncounterCombatantAiResult[]): string {
  const parts: string[] = [];
  if (result.environment) parts.push(`Environment: ${result.environment}`);
  if (result.tactics) parts.push(`Tactics: ${result.tactics}`);
  if (result.twist) parts.push(`Twist: ${result.twist}`);
  if (unmatched.length) parts.push(`Add manually: ${unmatched.map((u) => unmatchedLabel(u)).join(", ")}`);
  return toTiptapJson(parts.join("\n\n"));
}

export function useGenerateEncounter() {
  const { mutateAsync: createEncounter } = useCreateEncounter();
  // The page reads the party and the companions all the time (its panel is mounted on every DM page), so reading
  // them here adds no request: it is the same cache.
  const { data: party } = useActiveParty();
  const { data: companions } = useCompanions();
  const { generate, error: genError } = useEncounterGeneration();

  // The Bestiary is read only once a run needs it, as the page reads it only while its panel is open (#972).
  const wanted = ref(false);
  const { data: monsters } = useMonsterIndex(() => ({ enabled: wanted.value }));

  /**
   * Saves an encounter the way every generated one starts: the whole active party and the companions who fight, the
   * default factions, nothing else. Throws when the save fails. The wilderness roll (#1449) saves through this too,
   * with no model behind it (`ai_provenance` null).
   */
  async function saveStartedEncounter(fields: {
    name: string;
    /** Tiptap JSON, as `toTiptapJson` writes it. */
    description: string;
    combatants: CombatantDef[];
    /** The place of this campaign the fight happens in (the Atlas lists it there). */
    locationId: string | null;
    provenance: Encounter["ai_provenance"];
  }): Promise<Encounter> {
    // Never build an encounter against a party that has not arrived: it would start without them.
    if (party.value === undefined || companions.value === undefined) {
      throw new Error("The party has not loaded yet. Try again in a moment.");
    }
    return createEncounter({
      name: fields.name,
      description: fields.description,
      party_member_ids: party.value.map((m) => m.id),
      // Companions come along too, matching what EncounterDetail does for a hand-built new encounter ("start with
      // the whole party, bench whoever shouldn't join"). They also count as allies in the difficulty calculation:
      // leaving them out would make the generated encounter read as harder than the identical one built by hand.
      companion_ids: companions.value.filter(takesPartInCombat).map((c) => c.id),
      party_member_factions: {},
      combatants: fields.combatants,
      factions: [...DEFAULT_FACTIONS],
      item_ids: [],
      trap_ids: [],
      reward_currency_pools: [],
      events: [],
      location_id: fields.locationId,
      is_finished: false,
      lair_enabled: false,
      lair_owner_def_id: null,
      ai_provenance: fields.provenance,
    });
  }

  /** Saves an encounter with `combatants`; `unmatched` names go to the description. Throws when the save fails. */
  function saveGeneratedEncounter(
    result: EncounterAiResult,
    combatants: CombatantDef[],
    unmatched: EncounterCombatantAiResult[],
    /** The place of this campaign the fight happens in (the Atlas lists it there). The page's place picker and Ask both name one. */
    locationId: string | null = null,
  ): Promise<Encounter> {
    return saveStartedEncounter({
      name: result.name,
      description: buildEncounterDescription(result, unmatched),
      combatants,
      locationId,
      provenance: result.ai_provenance ?? null,
    });
  }

  /** Generates an encounter and resolves its creatures against the Bestiary, and saves nothing. */
  async function generateEncounterDraft(concept: string, options: EncounterGenerationOptions): Promise<EncounterDraftOutcome> {
    // Checked up front: `generate` returns null on this without touching its error, which would read stale.
    if (isAnyAiGenerating.value) return { draft: null, error: "Another AI generation is already in progress." };
    wanted.value = true;
    const result = await generate(concept, options);
    if (!result) return { draft: null, error: genError.value ?? "Encounter generation failed." };
    // Resolving against a Bestiary that has not arrived would read every name as missing and save an empty encounter.
    await until(() => monsters.value !== undefined && party.value !== undefined && companions.value !== undefined)
      .toBe(true, { timeout: DATA_WAIT_MS, throwOnTimeout: true });
    const bestiary = monsters.value;
    if (bestiary === undefined) throw new Error("The Bestiary did not load.");
    const resolved = resolveGeneratedCombatants(result.combatants, bestiary);
    return { draft: { result, matched: resolved.matched, unmatched: resolved.unmatched }, error: null };
  }

  /** Saves a draft as the encounter it shows, set in `locationId`. Throws when the save fails. */
  function saveEncounterDraft(draft: EncounterDraft, locationId: string | null): Promise<Encounter> {
    return saveGeneratedEncounter(draft.result, draft.matched.map((m) => m.def), draft.unmatched, locationId);
  }

  return { saveGeneratedEncounter, saveStartedEncounter, generateEncounterDraft, saveEncounterDraft };
}
