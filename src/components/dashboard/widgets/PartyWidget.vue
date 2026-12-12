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
      <div v-for="member in party" :key="member.id" class="bg-card px-3 py-2.5 flex flex-col gap-1.5">
        <!-- Name row -->
        <div class="flex items-center gap-2">
          <div v-if="lowArt" class="shrink-0" :title="partyMemberOnline(member.id) ? 'Online' : 'Offline'">
            <span
              class="block h-2.5 w-2.5 rounded-full"
              :class="partyMemberOnline(member.id) ? 'bg-tone-success' : 'bg-muted-foreground/30'"
            />
          </div>
          <div v-else class="relative h-8 w-8 shrink-0">
            <div class="h-8 w-8 rounded-full overflow-hidden bg-secondary">
              <FocalImage v-bind="portraitProps(member)" format="token" record />
            </div>
            <span
              class="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-card"
              :class="partyMemberOnline(member.id) ? 'bg-tone-success' : 'bg-muted-foreground/30'"
            />
          </div>
          <div class="min-w-0 flex-1">
            <p class="text-heading-xs font-semibold text-foreground truncate leading-tight">{{ member.name }}</p>
            <p class="text-caption text-muted-foreground italic truncate leading-tight">{{ memberSubtitle(member, speciesNameOf(member)) }}</p>
          </div>
          <DmRulingControl v-if="auth.isDM" :member="member" class="shrink-0" />
          <div class="text-right shrink-0">
            <span class="text-heading-sm font-bold" :class="hpColor(hpFor(member).current, hpFor(member).max)">{{ hpFor(member).current }}</span>
            <span class="text-caption text-muted-foreground" :title="hpFor(member).tip">/{{ hpFor(member).max }}</span>
          </div>
        </div>
        <!-- HP bar -->
        <div class="h-1.5 w-full rounded-full bg-muted overflow-hidden">
          <div
            class="h-full rounded-full transition-all"
            :class="hpBarColor(hpFor(member).current, hpFor(member).max)"
            :style="{ width: `${Math.max(0, Math.min(100, (hpFor(member).current / hpFor(member).max) * 100))}%` }"
          />
        </div>
        <!-- Quick stats -->
        <div class="flex items-center gap-1 flex-wrap">
          <TagChip class="inline-flex items-center gap-1" :title="acTitle(member)">AC {{ acOf(member) }}</TagChip>
          <TagChip class="inline-flex items-center gap-1" title="Passive Perception">
            <IconReveal class="h-2.5 w-2.5" />{{ passiveScore(member, "perception", jackFor(member), scoresOf(member)) }}
          </TagChip>
          <AwarenessRollButton
            v-if="awarenessOn"
            :member="member"
            :jack="jackFor(member)"
            :roll="awarenessRolls?.get(member.id)"
            :pending="spend.isPending.value"
            @use="spend.mutate([member.id])"
          />
          <TagChip class="inline-flex items-center gap-1" title="Passive Insight">
            <IconMind class="h-2.5 w-2.5" />{{ passiveScore(member, "insight", jackFor(member), scoresOf(member)) }}
          </TagChip>
          <span v-if="member.inspiration" class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-primary/20 border border-primary/40 text-label text-primary">★ Insp.</span>
        </div>
        <!-- Conditions + Curses -->
        <div v-if="member.conditions?.length || member.curses?.length || activeEffectsOf(member).length" class="flex flex-wrap gap-1">
          <span v-for="cond in member.conditions" :key="cond.name" class="px-1.5 py-0.5 rounded bg-destructive/10 border border-destructive/20 text-label text-destructive">{{ cond.name }}</span>
          <span v-for="curse in member.curses" :key="curse" class="px-1.5 py-0.5 rounded bg-tone-arcane/10 border border-tone-arcane/30 text-label text-ink-arcane">Cursed: {{ curse }}</span>
          <span v-for="entry in activeEffectsOf(member)" :key="entry.id" class="px-1.5 py-0.5 rounded bg-tone-arcane/10 border border-tone-arcane/30 text-label text-ink-arcane">{{ effectLabel(entry, member) }}</span>
        </div>
        <!-- DM tracker buttons -->
        <DmTrackerButtons
          v-if="auth.isDM && campaign.activeCampaignId"
          :party-member-id="member.id"
          :campaign-id="campaign.activeCampaignId"
        />
      </div>
    </div>
  </DashboardWidget>
</template>

<script setup lang="ts">
import TagChip from "@/components/common/TagChip.vue";
import { computed } from "vue";
import { IconMind, IconNavParty, IconReveal } from "@/lib/icons";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useTrackerStates } from "@/composables/dashboard/useTrackerState";
import { useRules } from "@/composables/rules/useRules";
import { useArmorClass } from "@/composables/party/useArmorClass";
import { useHpMax } from "@/composables/party/useHpMax";
import { passiveScore } from "@/rules/skillCheck";
import { useMemberScores } from "@/composables/party/useMemberScores";
import { activeEffectsOf } from "@/rules/activeEffects";
import { dmRulingsOf, rulingChipLabel } from "@/rules/dmRulings";
import DmRulingControl from "@/components/party/DmRulingControl.vue";
import { useCampaignJackOfAllTrades } from "@/composables/party/useJackOfAllTrades";
import { useAwarenessRolls, useUseAwarenessRolls } from "@/composables/party/useAwarenessRolls";
import { describeAc } from "@/rules/armorClass";
import { useSpeciesNames } from "@/composables/rules/useSpecies";
import { useMemberClassLabels } from "@/composables/party/useMemberClassLabels";
import { useCampaignMembers } from "@/composables/campaign/useCampaignMembers";
import { useCampaignPresence } from "@/composables/campaign/useCampaignPresence";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import FocalImage from "@/components/common/media/FocalImage.vue";
import { useLowArt } from "@/composables/useLowArt";
import AppButton from "@/components/common/controls/AppButton.vue";
import AwarenessRollButton from "@/components/party/AwarenessRollButton.vue";
import UseAllAwarenessButton from "@/components/party/UseAllAwarenessButton.vue";
import DmTrackerButtons from "@/components/rules/DmTrackerButtons.vue";
import DashboardWidget from "../DashboardWidget.vue";
import type { ActiveEffect, PartyMember } from "@/types/party.types";
import { placeholderUrl } from "@/lib/placeholderFocalPoints";
import { useFormPortraits } from "@/composables/party/useFormPortraits";


/** The numbers that change during play — HP, conditions, inspiration — plus
 *  who is actually at the table, from campaign presence. */
const auth = useAuthStore();
const campaign = useCampaignStore();
const { acFor, acBreakdownFor } = useArmorClass();
// The maximum is what its rules make of the stored number, as on the sheet.
const { hpFor } = useHpMax();
const { scoresOf } = useMemberScores();
const { jackFor } = useCampaignJackOfAllTrades();
/** A wild-shaped member has the beast's AC, as everywhere else. */
const acOf = (m: PartyMember) => m.wildshape_state?.beast_ac ?? acFor(m);
const acTitle = (m: PartyMember) =>
  m.wildshape_state ? `Wild Shape: ${m.wildshape_state.beast_name}` : describeAc(acBreakdownFor(m));
const { data: party, isError: partyIsError, refetch: refetchParty } = useActiveParty();
// The party body (and so each member's DmTrackerButtons) mounts only after the
// party and memorials load, which put these two reads a round behind. The
// buttons read the same cache entries; this only moves when the request starts.
// DM-only exactly as the buttons are, so a player never sends them.
useTrackerStates(() => auth.isDM);
useRules(() => auth.isDM);
const { enabled: awarenessOn, rolls: awarenessRolls } = useAwarenessRolls();
const spend = useUseAwarenessRolls();

/** A wild-shaped member wears the beast's face, as everywhere else — the
 *  beast's picture as it reads now (art tables merged), not only the copy the
 *  form took when it was assumed, which is null for a library beast whose
 *  picture lives in the art tables. */
const formPortraitOf = useFormPortraits(() => (party.value ?? []).map((m) => m.wildshape_state));
const { lowArt } = useLowArt();
/** A DM's ruling reads as what it does; any other effect keeps its own label. */
function effectLabel(entry: ActiveEffect, member: PartyMember): string {
  const ruling = dmRulingsOf(member).find((r) => r.id === entry.id);
  return ruling === undefined ? entry.label : rulingChipLabel(ruling);
}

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
const { data: campaignMembers } = useCampaignMembers();
const { isOnline } = useCampaignPresence();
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
  const m = (campaignMembers.value ?? []).find((cm) => cm.party_member_id === partyMemberId);
  return m ? isOnline(m.user_id) : false;
}

function hpColor(current: number, max: number): string {
  const pct = max > 0 ? current / max : 0;
  if (pct <= 0)    return "text-muted-foreground";
  if (pct <= 0.25) return "text-destructive";
  if (pct <= 0.5)  return "text-ink-caution";
  return "text-ink-success";
}

function hpBarColor(current: number, max: number): string {
  const pct = max > 0 ? current / max : 0;
  if (pct <= 0)    return "bg-muted-foreground/40";
  if (pct <= 0.25) return "bg-tone-danger";
  if (pct <= 0.5)  return "bg-tone-caution";
  return "bg-tone-success";
}
</script>
