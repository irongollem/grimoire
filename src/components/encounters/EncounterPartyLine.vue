<template>
  <div class="flex flex-col rounded-md bg-muted">
    <div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
      <SkeletonBlock v-if="partyLoading" class="h-4 w-64" />
      <p v-else-if="!party?.length && !companions?.length" class="text-body text-muted-foreground italic">
        No party members yet. Add heroes in the Party Tracker.
      </p>
      <p v-else class="min-w-48 flex-1 text-body text-foreground">
        <b>{{ heroesText }}</b><template v-if="line.levels">, {{ line.levels }}</template>
        <template v-if="line.companions.length">
          , <b>and {{ line.companions.length }} {{ line.companions.length === 1 ? "companion" : "companions" }}</b>
          <span class="text-muted-foreground"> ({{ line.companions.join(", ") }})</span>
        </template>
        <span v-if="line.benched.length" class="text-muted-foreground">. Benched: {{ line.benched.join(", ") }}</span>
      </p>
      <AppButton
        variant="subtle"
        size="sm"
        label="Choose who joins"
        class="shrink-0 bg-card"
        :aria-expanded="open"
        @click="open = !open"
      />
    </div>
    <Transition v-bind="drawerTransition()">
      <div v-show="open" class="border-t border-border p-3">
        <EncounterPartyRoster
          :party="party"
          :party-loading="partyLoading"
          :companions="companions"
          :party-member-ids="partyMemberIds"
          :companion-ids="companionIds"
          :party-member-factions="partyMemberFactions"
          :factions="factions"
          @toggle-party-member="$emit('toggle-party-member', $event)"
          @toggle-companion="$emit('toggle-companion', $event)"
          @set-member-faction="(id, faction) => $emit('set-member-faction', id, faction)"
        />
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import SkeletonBlock from "@/components/common/feedback/SkeletonBlock.vue";
import EncounterPartyRoster from "@/components/encounters/EncounterPartyRoster.vue";
import { partyLine } from "@/lib/encounters/partyLine";
import { drawerTransition } from "@/lib/motion";
import type { Companion } from "@/types/companion.types";
import type { FactionDef } from "@/types/encounter.types";
import type { PartyMember } from "@/types/party.types";

const {
  party = null,
  partyLoading = false,
  companions = null,
  partyMemberIds,
  companionIds,
  partyMemberFactions,
  factions,
} = defineProps<{
  party: PartyMember[] | null | undefined;
  partyLoading: boolean;
  companions: Companion[] | null | undefined;
  partyMemberIds: string[];
  companionIds: string[];
  partyMemberFactions: Record<string, string>;
  factions: FactionDef[];
}>();

defineEmits<{
  "toggle-party-member": [memberId: string];
  "toggle-companion": [companionId: string];
  "set-member-faction": [memberId: string, factionId: string];
}>();

const open = ref(false);
const line = computed(() => partyLine(party ?? [], companions ?? [], partyMemberIds, companionIds));
const heroesText = computed(() => {
  const n = line.value.heroes;
  if (n === 0) return "No heroes";
  return n === 1 ? "1 hero" : `${n} heroes`;
});
</script>
