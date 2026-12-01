<template>
  <div class="flex flex-col" data-testid="level-grant-tool">
    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
      <p class="min-w-0 flex-1 text-caption italic text-muted-foreground">
        {{ compact ? "Hand out levels." : "Hand out levels to one character or to everyone. The player spends it on their own sheet." }}
      </p>
      <AppButton
        variant="primary"
        size="sm"
        label="Level up everyone"
        :disabled="givable.length === 0 || partyGrant.isPending.value"
        :loading="partyGrant.isPending.value"
        @click="levelUpEveryone"
      />
    </div>

    <ListSkeleton v-if="party === undefined && !isError" variant="rows" :count="3" />
    <div v-else-if="isError" class="px-4 py-6 text-center">
      <p class="text-body text-destructive">The party could not be loaded.</p>
      <AppButton class="mt-2" label="Retry" size="sm" variant="destructive" @click="refetch()" />
    </div>
    <p v-else-if="!party?.length" class="px-4 py-6 text-center text-body italic text-muted-foreground">
      There are no characters in this campaign yet.
    </p>
    <ul v-else class="divide-y divide-border">
      <LevelGrantRow v-for="member in party" :key="member.id" :member="member" :class-label="labelOf(member.id)" />
    </ul>

    <div v-if="!compact" class="border-t border-border px-4 py-2.5">
      <AppButton variant="link" size="inline-xs" :label="showRecent ? 'Hide recent' : 'Recent'" @click="showRecent = !showRecent" />
      <template v-if="showRecent">
        <ListSkeleton v-if="recent === undefined && !recentError" variant="text" :count="3" />
        <p v-else-if="recentError" class="mt-1 text-caption text-destructive">The recent levels could not be loaded.</p>
        <p v-else-if="!recent?.length" class="mt-1 text-caption italic text-muted-foreground">No levels have been handed out yet.</p>
        <ul v-else class="mt-1 space-y-0.5">
          <li v-for="event in recent" :key="event.id" class="text-caption text-muted-foreground" :class="event.takenBack && 'line-through'">
            {{ event.memberName }} was given a level, {{ shortDate(event.grantedAt) }}<span v-if="event.takenBack" class="no-underline"> (taken back)</span>
          </li>
        </ul>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import ListSkeleton from "@/components/common/feedback/ListSkeleton.vue";
import LevelGrantRow from "@/components/party/LevelGrantRow.vue";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useCampaignLevelGrants, useGrantLevelToParty } from "@/composables/party/useLevelGrants";
import { useMemberClassLabels } from "@/composables/party/useMemberClassLabels";
import { useConfirm } from "@/composables/useConfirm";
import { useToast } from "@/composables/useToast";
import { MAX_CHARACTER_LEVEL } from "@/rules/levelReadiness";
import { useCampaignStore } from "@/stores/campaign";

/**
 * The DM's level-up tool (#1298): every character with its state in words, a level to give or take back, and one
 * click that gives the whole party a level. Used by the dashboard widget (`compact`) and the Party screen's dialog.
 * Fallen characters are not listed (`useActiveParty`).
 */
const { compact = false } = defineProps<{ compact?: boolean }>();

const campaign = useCampaignStore();
const { confirm } = useConfirm();
const toast = useToast();
const { data: party, isError, refetch } = useActiveParty();
const { labelOf } = useMemberClassLabels(() => party.value ?? []);
const partyGrant = useGrantLevelToParty();
const showRecent = ref(false);
const { data: recent, isError: recentError } = useCampaignLevelGrants(showRecent);

/** Who a level can still be given to: a character at the level cap holds no more. */
const givable = computed(() => (party.value ?? []).filter((member) => member.level < MAX_CHARACTER_LEVEL));

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

async function levelUpEveryone() {
  const campaignId = campaign.activeCampaignId;
  if (!campaignId || givable.value.length === 0) return;
  const count = givable.value.length;
  const ok = await confirm(`Give every character a level? ${count === 1 ? "1 character" : `${count} characters`} will get one.`, {
    title: "Level up everyone",
    confirmLabel: "Give a level",
    danger: false,
  });
  if (!ok) return;
  try {
    const given = await partyGrant.mutateAsync(campaignId);
    toast.success(given === 1 ? "1 character was given a level." : `${given} characters were given a level.`);
  } catch (error) {
    toast.error(toast.fromError(error, "Could not give everyone a level."));
  }
}
</script>
