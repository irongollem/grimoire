<template>
  <!-- NPCs at this location -->
  <template v-if="locationNpcs?.length">
    <div class="flex items-center justify-between mt-2">
      <h2 class="text-heading-sm font-bold text-foreground">
        People in the Area
        <span class="font-fell font-normal text-muted-foreground"
          >({{ locationNpcs.length }})</span
        >
      </h2>
      <AppButton
        v-if="locationNpcs.length > 3"
        variant="ghost"
        size="inline-xs"
        :label="npcsExpanded ? 'Show less' : `Show all ${locationNpcs.length}`"
        @click="npcsExpanded = !npcsExpanded"
      />
    </div>
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      <RouterLink
        v-for="npc in npcsExpanded ? locationNpcs : locationNpcs.slice(0, 3)"
        :key="npc.id"
        :to="`/npcs/${npc.id}`"
        class="group flex items-center gap-3 rounded-lg border border-border bg-card hover:border-primary/50 transition-colors p-3 overflow-hidden"
      >
        <div class="flex-1 min-w-0">
          <p
            class="text-heading-xs font-semibold text-foreground truncate"
          >
            {{ npc.name }}
          </p>
          <p
            v-if="npc.occupation || npc.race"
            class="text-caption text-muted-foreground italic truncate"
          >
            {{ [npc.race, npc.occupation].filter(Boolean).join(" · ") }}
          </p>
          <p
            v-if="npc.location_id && npc.location_id !== locationId"
            class="text-caption-sm text-muted-foreground/60 truncate mt-0.5"
          >
            {{ allLocationsMap.get(npc.location_id)?.name ?? "" }}
          </p>
        </div>
        <IconChevronRight
          class="h-3.5 w-3.5 text-muted-foreground group-hover:text-primary transition-colors shrink-0"
        />
      </RouterLink>
    </div>
  </template>

  <!-- Encounters at this location -->
  <template v-if="locationEncounters?.length">
    <div class="flex items-center justify-between mt-2">
      <h2 class="text-heading-sm font-bold text-foreground">
        Encounters Here
        <span class="font-fell font-normal text-muted-foreground"
          >({{ locationEncounters.length }})</span
        >
      </h2>
    </div>
    <div class="flex flex-col gap-2">
      <RouterLink
        v-for="enc in locationEncounters"
        :key="enc.id"
        :to="`/encounters/${enc.id}`"
        class="group flex items-center gap-3 rounded-lg border border-border bg-card hover:border-primary/50 transition-colors px-4 py-3"
      >
        <span
          class="flex-1 text-heading-xs font-semibold text-foreground truncate"
          >{{ enc.name }}</span
        >
        <span
          v-if="enc.is_finished"
          class="text-label text-muted-foreground"
          >Done</span
        >
        <IconChevronRight
          class="h-3.5 w-3.5 text-muted-foreground group-hover:text-primary transition-colors shrink-0"
        />
      </RouterLink>
    </div>
  </template>

  <!-- Party members currently here -->
  <div class="flex items-center justify-between mt-2">
    <h2 class="text-heading-sm font-bold text-foreground">
      Currently Here
      <span
        v-if="membersHere.length"
        class="font-fell font-normal text-muted-foreground"
        >({{ membersHere.length }})</span
      >
    </h2>
  </div>

  <div v-if="membersHere.length" class="flex flex-wrap gap-2">
    <div
      v-for="m in membersHere"
      :key="m.id"
      class="flex items-center gap-2 rounded-md border border-border bg-card px-3 py-1.5"
    >
      <RouterLink
        :to="`/party/${m.id}`"
        class="text-caption font-semibold text-foreground hover:text-primary transition-colors"
      >
        {{ m.name }}
      </RouterLink>
      <span
        v-if="classLabels.labelOf(m.id)"
        class="text-caption-sm text-muted-foreground italic"
        >{{ classLabels.labelOf(m.id) }}</span
      >
      <!-- A follower has nothing to clear — they're here only because the
           party is. Only an explicit override gets the "rejoin" control. -->
      <span
        v-if="!hasOverrideHere(m)"
        class="ml-1 text-caption-sm text-muted-foreground/60 italic"
        >with the party</span
      >
      <AppButton
        v-else
        variant="ghost"
        tone="danger"
        size="inline-xs"
        class="ml-1"
        label="×"
        tooltip="Rejoin the party"
        @click="removeMember(m.id)"
      />
    </div>
  </div>
  <p v-else class="text-caption text-muted-foreground italic">
    No party members currently here.
  </p>

  <!-- Add member to location -->
  <div class="flex items-center gap-2">
    <EntityCombobox
      v-model="newResidentId"
      :options="availableMembers"
      placeholder="Move a party member here…"
    />
    <AppButton
      variant="primary"
      size="sm"
      label="Move here"
      class="shrink-0"
      :disabled="!newResidentId || movingMember"
      @click="addMember"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue';
import { IconChevronRight } from '@/lib/icons';
import EntityCombobox from '@/components/common/controls/EntityCombobox.vue';
import AppButton from '@/components/common/controls/AppButton.vue';
import { useParty, useUpdatePartyMember } from '@/composables/party/useParty';
import { useMemberClassLabels } from '@/composables/party/useMemberClassLabels';
import { useNpcsByLocations } from '@/composables/npcs/useNpcs';
import { useEncountersByLocation } from '@/composables/encounters/useEncounters';
import { useCampaignStore } from '@/stores/campaign';
import { effectiveLocationId } from '@/lib/partyPosition';
import type { LocationSummary } from '@/types/location.types';
import type { PartyMember } from '@/types/party.types';

const { locationId, npcLocationIds, allLocations } = defineProps<{
  locationId: string;
  /** flat list of location id + all descendant ids — for NPC query */
  npcLocationIds: string[];
  allLocations: LocationSummary[];
}>();

// ── NPC data ──────────────────────────────────────────────────────────────────
const { data: locationNpcs } = useNpcsByLocations(computed(() => npcLocationIds));
const { data: locationEncounters } = useEncountersByLocation(locationId);

const allLocationsMap = computed<Map<string, LocationSummary>>(() => {
  const m = new Map<string, LocationSummary>();
  for (const l of allLocations) m.set(l.id, l);
  return m;
});

const npcsExpanded = ref(false);

// ── Party members ─────────────────────────────────────────────────────────────
// #786: current_location_id on a member is an override; a member with none
// is wherever the party is. Both lists here read the derived position, not
// the raw column — otherwise a follower would neither show as "currently
// here" nor be excluded from "move here", inviting a redundant pin.
const { data: allPartyMembers } = useParty();
const campaign = useCampaignStore();
const { mutateAsync: updatePartyMember, isPending: movingMember } = useUpdatePartyMember();

function memberEffectiveLocationId(m: PartyMember): string | null {
  return effectiveLocationId(m, campaign.activeCampaign?.current_location_id ?? null);
}

/** True only when this member is pinned here explicitly, as opposed to being
 *  here because that's where the party is. Only the former has an override
 *  to clear. */
function hasOverrideHere(m: PartyMember): boolean {
  return m.current_location_id === locationId;
}

const membersHere = computed(() =>
  (allPartyMembers.value ?? []).filter((m) => memberEffectiveLocationId(m) === locationId),
);

const classLabels = useMemberClassLabels(() => membersHere.value);

const availableMembers = computed(() =>
  (allPartyMembers.value ?? []).filter((m) => memberEffectiveLocationId(m) !== locationId),
);

const newResidentId = ref('');

async function addMember() {
  if (!newResidentId.value) return;
  await updatePartyMember({
    id: newResidentId.value,
    update: { current_location_id: locationId },
  });
  newResidentId.value = '';
}

async function removeMember(memberId: string) {
  await updatePartyMember({ id: memberId, update: { current_location_id: null } });
}
</script>
