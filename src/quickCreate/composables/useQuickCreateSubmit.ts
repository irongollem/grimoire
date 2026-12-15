/** Files one quick create: the quota, the insert and what the DM is told about it. */
import { ref } from "vue";
import { useCreateEncounter } from "@/composables/encounters/useEncounters";
import { useCreateLocation } from "@/composables/locations/useLocations";
import { useCreateNote } from "@/composables/notes/useNotes";
import { useCreateNpc } from "@/composables/npcs/useNpcs";
import { useCreateQuest } from "@/composables/quests/useQuests";
import { useQuota } from "@/composables/billing/useQuota";
import { useToast } from "@/composables/useToast";
import { isQuotaExceeded } from "@/lib/quotaError";
import type { QuotaResource } from "@/types/subscription.types";
import { QUICK_CREATE_KINDS } from "../lib/quickCreateKinds";
import { encounterPayload, locationPayload, notePayload, npcPayload, questPayload } from "../lib/quickCreatePayloads";
import type { QuickCreateType } from "../public/useQuickCreate";
import { count } from "@/lib/usage/usageBuffer";

export interface QuickCreateDraft {
  type: QuickCreateType;
  name: string;
  line: string;
  /** The combobox's value: empty when no place is picked. */
  placeId: string;
}

export function useQuickCreateSubmit() {
  const toast = useToast();
  const createNpc = useCreateNpc();
  const createQuest = useCreateQuest();
  const createNote = useCreateNote();
  const createEncounter = useCreateEncounter();
  const createLocation = useCreateLocation();
  const quotas: Record<QuickCreateType, ReturnType<typeof useQuota>> = {
    npc: useQuota(QUICK_CREATE_KINDS.npc.resource),
    quest: useQuota(QUICK_CREATE_KINDS.quest.resource),
    note: useQuota(QUICK_CREATE_KINDS.note.resource),
    encounter: useQuota(QUICK_CREATE_KINDS.encounter.resource),
    location: useQuota(QUICK_CREATE_KINDS.location.resource),
  };

  const pending = ref(false);
  /** The cap to sell past, while its paywall is up. */
  const paywall = ref<QuotaResource | null>(null);

  const inserts: Record<QuickCreateType, (name: string, line: string, placeId: string | null) => Promise<{ id: string }>> = {
    npc: (name, line, placeId) => createNpc.mutateAsync(npcPayload(name, line, placeId)),
    quest: (name, line, placeId) => createQuest.mutateAsync(questPayload(name, line, placeId)),
    note: (name, line) => createNote.mutateAsync(notePayload(name, line)),
    encounter: (name, line, placeId) => createEncounter.mutateAsync(encounterPayload(name, line, placeId)),
    location: (name, line, placeId) => createLocation.mutateAsync(locationPayload(name, line, placeId)),
  };

  /** Whether the plan has room for one more; opens the paywall when it does not. */
  function hasRoom(type: QuickCreateType): boolean {
    if (quotas[type].canCreate.value) return true;
    paywall.value = QUICK_CREATE_KINDS[type].resource;
    return false;
  }

  /** The new record's id, or null when nothing was filed. The draft is read once, so later edits do not change it. */
  async function submit({ type, name, line, placeId }: QuickCreateDraft): Promise<string | null> {
    const trimmed = name.trim();
    if (pending.value || !trimmed || !hasRoom(type)) return null;
    pending.value = true;
    try {
      const { id } = await inserts[type](trimmed, line.trim(), placeId || null);
      count("action", "quick_create");
      toast.success(`${trimmed} filed under ${QUICK_CREATE_KINDS[type].section}`);
      return id;
    } catch (e) {
      // The cap can be reached between the read above and the insert.
      if (isQuotaExceeded(e)) paywall.value = QUICK_CREATE_KINDS[type].resource;
      else toast.error(toast.fromError(e));
      return null;
    } finally {
      pending.value = false;
    }
  }

  return { submit, pending, paywall, hasRoom };
}
