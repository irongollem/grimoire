<template>
  <DashboardWidget tour="dm-party" title="Party" max-height="none" :loading="partyLoading" :empty="partyEmpty">
    <template #action>
      <div class="flex items-center gap-3">
        <UseAllAwarenessButton />
        <AppButton to="/downtime" variant="link" size="inline-xs" label="Grant downtime →" />
        <AppButton to="/party" variant="link" size="inline-xs" label="Full tracker →" />
      </div>
    </template>
    <template #empty>
      <!-- A session-layer 401 surfaces here as isError, not as an empty roster —
           conflating the two is the bug this widget used to have (RLS returning
           `200 []` unauthenticated read as "no party members yet"). -->
      <div v-if="partyIsError" class="px-4 py-6 text-center">
        <p class="text-body text-destructive">Party could not be loaded.</p>
        <AppButton class="mt-2" label="Retry" size="sm" variant="destructive" @click="refetchParty()" />
      </div>
      <div v-else class="px-4 py-6 text-center">
        <IconNavParty class="h-6 w-6 mx-auto mb-2 text-muted-foreground/30" />
        <p class="text-body text-muted-foreground italic">No party members yet.</p>
        <AppButton to="/party" variant="link" size="inline" class="mt-2" label="+ Add Members" />
      </div>
    </template>
    <div v-if="party?.length" class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-px bg-border">
      <PartyWidgetMember
        v-for="member in party"
        :key="member.id"
        :member="member"
        :subtitle="memberSubtitle(member, speciesNameOf(member))"
        :online="partyMemberOnline(member.id)"
        :portrait="portraitProps(member)"
      />
    </div>
  </DashboardWidget>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { IconNavParty } from "@/lib/icons";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useTrackerStates } from "@/composables/dashboard/useTrackerState";
import { useRules } from "@/composables/rules/useRules";
import { useSpeciesNames } from "@/composables/rules/useSpecies";
import { useMemberClassLabels } from "@/composables/party/useMemberClassLabels";
import { useHeroPresence } from "@/composables/party/useHeroPresence";
import { useFormPortraits } from "@/composables/party/useFormPortraits";
import { useAuthStore } from "@/stores/auth";
import { placeholderUrl } from "@/lib/placeholderFocalPoints";
import AppButton from "@/components/common/controls/AppButton.vue";
import UseAllAwarenessButton from "@/components/party/UseAllAwarenessButton.vue";
import DashboardWidget from "../DashboardWidget.vue";
import PartyWidgetMember from "./PartyWidgetMember.vue";
import type { PartyMember } from "@/types/party.types";

/** The numbers that change during play — HP, conditions, inspiration — plus
 *  who is actually at the table, from campaign presence. */
const auth = useAuthStore();
const { data: party, isError: partyIsError, refetch: refetchParty } = useActiveParty();
// The party body (and so each member's DmTrackerButtons) mounts only after the
// party and memorials load, which put these two reads a round behind. The
// buttons read the same cache entries; this only moves when the request starts.
// DM-only exactly as the buttons are, so a player never sends them.
useTrackerStates(() => auth.isDM);
useRules(() => auth.isDM);

/** A wild-shaped member wears the beast's face, as everywhere else — the
 *  beast's picture as it reads now (art tables merged), not only the copy the
 *  form took when it was assumed, which is null for a library beast whose
 *  picture lives in the art tables. */
const formPortraitOf = useFormPortraits(() => (party.value ?? []).map((m) => m.wildshape_state));

function portraitProps(member: PartyMember) {
  const { src, focalPoint, alt, shaped } = formPortraitOf(member, member.wildshape_state);
  return { src, focalPoint, alt, placeholder: placeholderUrl(shaped ? "monster" : "character") };
}

// `isLoading` (isPending && isFetching) reports false while disabled or between
// fetches, so a query with no active campaign yet reads as "not loading" with
// undefined data — the trap behind the original bug. `!data` is the honest
// "no answer yet" check; it is true for both the disabled and in-flight cases.
const partyLoading = computed(() => !partyIsError.value && !party.value);
const partyEmpty = computed(() => partyIsError.value || party.value?.length === 0);
const speciesNameOf = useSpeciesNames(() => party.value ?? []);
const presence = useHeroPresence();
const { labelOf: memberClassLabel } = useMemberClassLabels(() => party.value ?? []);

function memberSubtitle(member: PartyMember, speciesName: string | null): string {
  const lvl = member.level;
  return [
    speciesName,
    memberClassLabel(member.id),
    lvl ? `Lvl ${lvl}` : null,
  ].filter(Boolean).join(" \u00b7 ") || "\u2014";
}

function partyMemberOnline(partyMemberId: string): boolean {
  return presence.value?.(partyMemberId).online === true;
}
</script>
