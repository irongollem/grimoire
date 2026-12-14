<template>
  <div class="bg-card px-3 py-2.5 flex flex-col gap-1.5">
    <!-- Name row -->
    <div class="flex items-center gap-2">
      <div v-if="lowArt" class="shrink-0" :title="online ? 'Online' : 'Offline'">
        <span class="block h-2.5 w-2.5 rounded-full" :class="online ? 'bg-tone-success' : 'bg-muted-foreground/30'" />
      </div>
      <LookupName v-else :subject="subject" class="shrink-0 no-underline" :aria-label="`Look up ${member.name}`">
        <div class="relative h-8 w-8">
          <div class="h-8 w-8 rounded-full overflow-hidden bg-secondary">
            <FocalImage v-bind="portrait" format="token" record />
          </div>
          <span
            class="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-card"
            :class="online ? 'bg-tone-success' : 'bg-muted-foreground/30'"
          />
        </div>
      </LookupName>
      <div class="min-w-0 flex-1">
        <p class="flex min-w-0 leading-tight">
          <LookupName :subject="subject" class="text-heading-xs font-semibold text-foreground">{{ member.name }}</LookupName>
        </p>
        <p class="text-caption text-muted-foreground italic truncate leading-tight">{{ subtitle }}</p>
      </div>
      <DmRulingControl v-if="auth.isDM" :member="member" class="shrink-0" />
    </div>
    <HeroHpReadout :member="member" density="compact" />
    <HeroHpControls v-if="auth.isDM" :member="member" density="compact" />
    <!-- Quick stats -->
    <div class="flex items-center gap-1 flex-wrap">
      <TagChip class="inline-flex items-center gap-1" :title="acTitle">AC {{ ac }}</TagChip>
      <TagChip class="inline-flex items-center gap-1" title="Passive Perception">
        <IconReveal class="h-2.5 w-2.5" />{{ passiveScore(member, "perception", jack, scoresOf(member)) }}
      </TagChip>
      <AwarenessRollButton
        v-if="awarenessOn"
        :member="member"
        :jack="jack"
        :roll="awarenessRolls?.get(member.id)"
        :pending="spend.isPending.value"
        @use="spend.mutate([member.id])"
      />
      <TagChip class="inline-flex items-center gap-1" title="Passive Insight">
        <IconMind class="h-2.5 w-2.5" />{{ passiveScore(member, "insight", jack, scoresOf(member)) }}
      </TagChip>
      <span v-if="member.inspiration" class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-primary/20 border border-primary/40 text-label text-primary">★ Insp.</span>
    </div>
    <!-- Conditions, curses and lasting effects: the DM changes them here, anyone else reads them -->
    <PartyConditionsPanel v-if="auth.isDM" :member="member" />
    <div v-else-if="member.conditions?.length || member.curses?.length || activeEffectsOf(member).length" class="flex flex-wrap gap-1">
      <span v-for="cond in member.conditions" :key="cond.name" class="px-1.5 py-0.5 rounded bg-destructive/10 border border-destructive/20 text-label text-destructive">{{ cond.name }}</span>
      <span v-for="curse in member.curses" :key="curse" class="px-1.5 py-0.5 rounded bg-tone-arcane/10 border border-tone-arcane/30 text-label text-ink-arcane">Cursed: {{ curse }}</span>
      <ActiveEffectChips :member="member" mode="name" />
    </div>
    <!-- DM tracker buttons -->
    <DmTrackerButtons
      v-if="auth.isDM && campaign.activeCampaignId"
      :party-member-id="member.id"
      :campaign-id="campaign.activeCampaignId"
    />
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import TagChip from "@/components/common/TagChip.vue";
import LookupName from "@/components/common/entity/LookupName.vue";
import FocalImage from "@/components/common/media/FocalImage.vue";
import ActiveEffectChips from "@/components/party/ActiveEffectChips.vue";
import AwarenessRollButton from "@/components/party/AwarenessRollButton.vue";
import DmRulingControl from "@/components/party/DmRulingControl.vue";
import HeroHpControls from "@/components/party/HeroHpControls.vue";
import HeroHpReadout from "@/components/party/HeroHpReadout.vue";
import PartyConditionsPanel from "@/components/party/PartyConditionsPanel.vue";
import DmTrackerButtons from "@/components/rules/DmTrackerButtons.vue";
import { useAwarenessRolls, useUseAwarenessRolls } from "@/composables/party/useAwarenessRolls";
import { useHeroAc } from "@/composables/party/useHeroAc";
import { useCampaignJackOfAllTrades } from "@/composables/party/useJackOfAllTrades";
import { useMemberScores } from "@/composables/party/useMemberScores";
import { provideCharacterRuleset } from "@/composables/rules/useRuleset";
import { useLowArt } from "@/composables/useLowArt";
import { IconMind, IconReveal } from "@/lib/icons";
import type { LookupSubject } from "@/lib/search/lookupSubject";
import { activeEffectsOf } from "@/rules/activeEffects";
import { passiveScore } from "@/rules/skillCheck";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import type { PartyMember } from "@/types/party.types";

/** One hero on the dashboard's party card: what changes during play, and the DM changes it in place (#1437). */
const { member, subtitle, online, portrait } = defineProps<{
  member: PartyMember;
  subtitle: string;
  online: boolean;
  /** The face on the card: the beast's while wild-shaped, which the parent resolves for the whole party at once. */
  portrait: { src: string | null; focalPoint?: { x: number; y: number } | null; alt: string; placeholder: string };
}>();

// One card per member: conditions below resolve per character.
provideCharacterRuleset(() => member);

const auth = useAuthStore();
const campaign = useCampaignStore();
const { lowArt } = useLowArt();
const { ac, acTitle } = useHeroAc(() => member);
const { jackFor } = useCampaignJackOfAllTrades();
const jack = computed(() => jackFor(member));
// The scores in effect (gear and features over the stored ones): a passive score reads these.
const { scoresOf } = useMemberScores();
const { enabled: awarenessOn, rolls: awarenessRolls } = useAwarenessRolls();
const spend = useUseAwarenessRolls();
const subject = computed<LookupSubject>(() => ({ kind: "party_member", id: member.id, name: member.name }));
</script>
