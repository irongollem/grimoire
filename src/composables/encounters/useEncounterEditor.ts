/**
 * The encounter builder's draft and how it reaches the server (#1437). An existing encounter saves itself
 * (`useAutosave`) over the merged draft of `useRecordDraft` (#946); a new one is written once, on request.
 */
import { computed, nextTick, ref } from "vue";
import { useAutosave } from "@/composables/useAutosave";
import { cloneDraftValue, draftValueEqual, useRecordDraft } from "@/composables/useRecordDraft";
import { useCreateEncounter, useUpdateEncounter } from "@/composables/encounters/useEncounters";
import { encounterTrapRefs, splitTrapRefs } from "@/lib/dungeon-features/library";
import { isQuotaExceeded } from "@/lib/quotaError";
import { deepEqual } from "@/lib/utils";
import { markEdited, type AiProvenance } from "@/ai/provenance";
import { DEFAULT_FACTIONS } from "@/types/encounter.types";
import type { CombatantDef, Encounter, EncounterEvent, EncounterUpdate } from "@/types/encounter.types";
import type { RewardCurrencyPool } from "@/types/quest.types";

function toDraft(enc: Encounter | null) {
  return {
    name: enc?.name ?? "New Encounter",
    description: enc?.description ?? "",
    location_id: (enc?.location_id ?? null) as string | null,
    party_member_ids: [...(enc?.party_member_ids ?? [])],
    companion_ids: [...(enc?.companion_ids ?? [])],
    party_member_factions: { ...enc?.party_member_factions } as Record<string, string>,
    combatants: cloneDraftValue(enc?.combatants ?? []) as CombatantDef[],
    factions: enc?.factions?.length
      ? cloneDraftValue(enc.factions)
      : cloneDraftValue(DEFAULT_FACTIONS),
    item_ids: [...(enc?.item_ids ?? [])],
    // Own and library traps are one list in the form; save splits them again.
    trapRefs: enc ? encounterTrapRefs(enc) : [],
    reward_currency_pools: cloneDraftValue(
      enc?.reward_currency_pools ?? [],
    ) as RewardCurrencyPool[],
    events: cloneDraftValue(enc?.events ?? []) as EncounterEvent[],
    lair_enabled: enc?.lair_enabled ?? false,
    lair_owner_def_id: (enc?.lair_owner_def_id ?? null) as string | null,
    audio_theme: (enc?.audio_theme ?? null) as string | null,
    ai_provenance: (enc?.ai_provenance ?? null) as AiProvenance | null,
  };
}
type EncounterDraft = ReturnType<typeof toDraft>;

const CONFLICT_LABELS: Record<keyof EncounterDraft, string> = {
  name: "Name",
  description: "Description",
  location_id: "Location",
  party_member_ids: "Party",
  companion_ids: "Companions",
  party_member_factions: "Party factions",
  combatants: "Combatants",
  factions: "Factions",
  item_ids: "Loot",
  trapRefs: "Traps",
  reward_currency_pools: "Loot",
  events: "Events",
  lair_enabled: "Lair",
  lair_owner_def_id: "Lair",
  audio_theme: "Audio theme",
  ai_provenance: "AI provenance",
};

function buildPayload(d: EncounterDraft) {
  return {
    name: d.name || "New Encounter",
    description: d.description || null,
    location_id: d.location_id || null,
    party_member_ids: d.party_member_ids,
    companion_ids: d.companion_ids,
    party_member_factions: d.party_member_factions,
    combatants: d.combatants,
    factions: d.factions,
    item_ids: d.item_ids,
    ...splitTrapRefs(d.trapRefs),
    reward_currency_pools: d.reward_currency_pools,
    events: d.events,
    lair_enabled: d.lair_enabled,
    lair_owner_def_id: d.lair_enabled ? d.lair_owner_def_id : null,
    // Empty means "ask for nothing", which is null rather than an empty string.
    audio_theme: d.audio_theme === null || d.audio_theme.trim() === "" ? null : d.audio_theme.trim(),
    ai_provenance: d.ai_provenance,
  };
}
type Payload = ReturnType<typeof buildPayload>;

/** `source` is the record being edited, null while creating. Which of the two is decided once, at setup. */
export function useEncounterEditor(source: () => Encounter | null) {
  const createMutation = useCreateEncounter();
  const updateMutation = useUpdateEncounter();
  const showPaywall = ref(false);

  const record = useRecordDraft({ source, identity: (enc) => enc.id, toDraft });
  const form = record.draft;
  const conflictLabels = computed(() => [...new Set(record.conflicts.value.map((k) => CONFLICT_LABELS[k]))]);

  // Columns written while the form moved on, so the draft's baseline has not caught up with them: they are sent
  // again, or an edit taken back during a save would leave the server on the value the DM undid.
  const unconfirmed = new Set<keyof Payload>();
  // While a write is out, any edit counts, including one back to the value the baseline still holds.
  let writing = false;

  // Heroes filled into a fight nobody had set up. They are a default, not an edit: opening the fight must not
  // read as unsaved. They are written with the DM's first edit, or by `save()` (Start fight).
  let defaults: Partial<Payload> | null = null;

  function fillDefault(field: "party_member_ids" | "companion_ids", ids: string[]) {
    form[field] = ids;
    defaults = { ...defaults, [field]: [...ids] };
  }

  /** True while the filled defaults are all that differs from the record; a real edit ends that for good. */
  function onlyDefaultsPending(): boolean {
    if (!defaults) return false;
    const pending = defaults;
    const only = Object.entries(record.changes(buildPayload))
      .every(([column, value]) => draftValueEqual(value, pending[column as keyof Payload]));
    if (!only) defaults = null;
    return only;
  }

  async function persist(snapshot: EncounterDraft) {
    const server = source();
    if (!server) return;
    // Only the columns this edit changed, so a stale cached copy cannot write untouched fields back (#946).
    const update: EncounterUpdate = record.changes(buildPayload);
    const payload = buildPayload(snapshot);
    for (const column of unconfirmed) Object.assign(update, { [column]: payload[column] });
    const columns = Object.keys(update) as (keyof Payload)[];
    if (columns.length > 0) {
      // Material edit detection (#606): only the fields the AI encounter generator writes; roster, location, loot,
      // audio theme and lair mechanics are DM configuration.
      const edited =
        snapshot.name !== server.name ||
        !deepEqual(snapshot.description || null, server.description) ||
        !deepEqual(snapshot.combatants, server.combatants);
      if (edited) update.ai_provenance = markEdited(snapshot.ai_provenance);
      writing = true;
      try {
        await updateMutation.mutateAsync({ id: server.id, update });
      } catch (e: unknown) {
        if (isQuotaExceeded(e)) showPaywall.value = true;
        throw e;
      } finally {
        writing = false;
      }
    }
    if (draftValueEqual(form, snapshot)) {
      unconfirmed.clear();
      record.commit();
    } else {
      for (const column of columns) unconfirmed.add(column);
    }
  }

  const autosave = source()
    ? useAutosave<EncounterDraft>({
        draft: form as EncounterDraft,
        initial: () => cloneDraftValue(form as EncounterDraft),
        // "Saved" is the merged record's answer, not a second baseline: a server row merging in is not an edit.
        equal: () => !writing && unconfirmed.size === 0 && (!record.dirty.value || onlyDefaultsPending()),
        save: persist,
        canSave: () => !!form.name.trim(),
        errorMessage: "Failed to save",
      })
    : null;

  let creating: Promise<string | null> | null = null;

  async function createOnce(): Promise<string | null> {
    try {
      const created = await createMutation.mutateAsync({ ...buildPayload(form as EncounterDraft), is_finished: false });
      return created.id;
    } catch (e: unknown) {
      creating = null;
      if (isQuotaExceeded(e)) { showPaywall.value = true; return null; }
      throw e;
    }
  }

  /**
   * Everything on screen is on the server: the id, or null when it could not be written (a failed save, a blank
   * name, a full quota). A new encounter is created here, once however often this is asked.
   */
  async function save(): Promise<string | null> {
    if (!autosave) return (creating ??= createOnce());
    const id = source()?.id;
    if (!id) return null;
    if (defaults) {
      // Now they count: a fresh array wakes the autosave's watcher, which sees the difference.
      defaults = null;
      form.party_member_ids = [...form.party_member_ids];
      await nextTick();
    }
    // A save that lands while the DM is still typing leaves a remainder; a failed or paused one is not retried.
    for (let attempt = 0; attempt < 3 && autosave.dirty.value; attempt++) {
      await autosave.saveNow();
      if (autosave.status.value === "error" || autosave.status.value === "paused") break;
    }
    return autosave.dirty.value ? null : id;
  }

  const isCreating = computed(() => createMutation.isPending.value);

  return { form, conflictLabels, fillDefault, reset: record.reset, autosave, save, isCreating, showPaywall, updateMutation };
}
