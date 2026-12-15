<template>
  <div class="max-w-3xl mx-auto space-y-8">
    <!-- Why the campaign you had open isn't, when the lens fence closed it (#847). -->
    <CampaignLensNotice />

    <div v-if="isLoading" class="flex justify-center py-8">
      <LoadingSpinner />
    </div>

    <template v-else>
      <!-- A player with no campaign has one thing to do, so the invite comes first (#1437 y6). -->
      <template v-for="section in sectionOrder" :key="section">
        <section v-if="section === 'join'" data-tour="join-campaign" class="space-y-3">
          <div v-if="isNewPlayer" class="space-y-1">
            <h1 class="text-heading font-bold text-foreground">Welcome to the table</h1>
            <p class="text-body text-muted-foreground">Your DM sends an invite link. Paste it here to join their campaign.</p>
          </div>
          <h2 v-else class="text-heading-sm font-semibold text-foreground">Join a campaign</h2>
          <InviteJoinForm variant="primary" tour="join-code" />
        </section>

        <section v-else-if="section === 'characters'" data-tour="character-pool" class="space-y-3">
          <div class="flex items-center justify-between gap-3">
            <h2 class="text-heading-sm font-semibold text-foreground">Your characters</h2>
            <AppButton
              v-if="!isNewPlayer || characters?.length"
              data-tour="create-character"
              variant="primary"
              size="sm"
              class="pointer-coarse:min-h-11"
              :icon="IconAdd"
              label="New character"
              :to="{ name: 'play-character-create' }"
            />
          </div>

          <p v-if="charactersError" class="text-body text-destructive" role="alert">
            {{ toast.fromError(charactersError, "Couldn't load your characters.") }}
          </p>

          <div
            v-else-if="!characters?.length && !keptSeats.length"
            class="rounded-lg border border-border bg-card p-4 space-y-3"
          >
            <p class="text-body text-foreground">
              No characters yet. Make one now, or wait and make it inside the campaign you join.
            </p>
            <AppButton
              :data-tour="isNewPlayer ? 'create-character' : undefined"
              variant="outline"
              size="md"
              class="pointer-coarse:min-h-11"
              :icon="IconAdd"
              label="Make a character"
              :to="{ name: 'play-character-create' }"
            />
          </div>

          <div v-else class="grid gap-3 sm:grid-cols-2">
            <CharacterPoolCard
              v-for="char in characters"
              :key="char.id"
              :character="char"
              :class-label="labelOf(char.id, { subclass: true })"
              :attached-campaign="campaignFor(char.campaign_id)"
              :available-campaigns="playerCampaigns"
              :waiting-count="waitingCounts.get(char.id) ?? 0"
            />
            <!-- A seat whose character is not in the player's own pool (the DM keeps it) has no card above. -->
            <div
              v-for="c in keptSeats"
              :key="c.id"
              data-testid="kept-seat"
              class="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3"
            >
              <div class="min-w-0">
                <p class="text-heading-xs font-semibold text-foreground truncate">{{ c.name }}</p>
                <p class="text-caption text-muted-foreground italic">Your character here is kept by your DM.</p>
              </div>
              <AppButton variant="primary" size="md" class="pointer-coarse:min-h-11" label="Continue" @click="playCampaign(c)" />
            </div>
          </div>
        </section>

        <section v-else-if="waitingCampaigns.length" data-tour="waiting-campaigns" class="space-y-3">
          <h2 class="text-heading-sm font-semibold text-foreground">Campaigns waiting for a character</h2>
          <div class="space-y-2">
            <div
              v-for="c in waitingCampaigns"
              :key="c.id"
              data-testid="waiting-campaign"
              class="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3"
            >
              <p class="min-w-0 text-body text-foreground truncate">{{ c.name }}</p>
              <AppButton variant="outline" size="md" class="pointer-coarse:min-h-11" label="Make a character" @click="playCampaign(c)" />
            </div>
          </div>
        </section>
      </template>

      <p v-if="campaignsError" class="text-body text-destructive" role="alert">
        {{ toast.fromError(campaignsError, "Couldn't load your campaigns.") }}
      </p>

      <div class="space-y-2 border-t border-border pt-3">
        <PlayerBooksPanel />
        <HomeFallenLink />
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
// #729/#730 — the player-mode home. Must render meaningfully for an account
// with no campaign membership at all: an empty character pool and the invite
// box are a valid first visit.
import { computed } from "vue";
import { useRouter } from "vue-router";
import InviteJoinForm from "@/components/player/InviteJoinForm.vue";
import { IconAdd } from "@/lib/icons";
import AppButton from "@/components/common/controls/AppButton.vue";
import LoadingSpinner from "@/components/common/feedback/LoadingSpinner.vue";
import PlayerBooksPanel from "@/components/player/PlayerBooksPanel.vue";
import CharacterPoolCard from "@/components/player/CharacterPoolCard.vue";
import HomeFallenLink from "@/components/player/HomeFallenLink.vue";
import CampaignLensNotice from "@/components/campaign/CampaignLensNotice.vue";
import { useCharacterPool } from "@/composables/party/useCharacterPool";
import { pendingCountByCharacter, useCharactersContentReviews } from "@/composables/party/useCharacterContentReviews";
import { useMemberClassLabels } from "@/composables/party/useMemberClassLabels";
import { usePlayerCampaigns } from "@/composables/campaign/useCampaigns";
import { useMyMemberships } from "@/composables/campaign/useCampaignMembers";
import { useToast } from "@/composables/useToast";
import { useCampaignStore } from "@/stores/campaign";
import { useAuthStore } from "@/stores/auth";
import type { Campaign } from "@/types/campaign.types";

const router = useRouter();
const campaignStore = useCampaignStore();
const auth = useAuthStore();
const toast = useToast();

const { data: characters, isPending: isPendingChars, error: charactersError } = useCharacterPool();
const { labelOf } = useMemberClassLabels(() => characters.value ?? []);

// Only campaigns where the caller's role is "player" — the waiting list and
// the per-card attach picker are scoped to these, never to campaigns the
// account DMs. The role scope lives in the query now (`usePlayerCampaigns`),
// so this view and the DM shell cannot answer "whose campaign is this?" two
// different ways.
const { data: playerCampaignData, isPending: isPendingCampaigns, error: playerCampaignsError } = usePlayerCampaigns();
const playerCampaigns = computed<Campaign[]>(() => playerCampaignData.value ?? []);
const { data: memberships, isPending: isPendingSeats, error: seatsError } = useMyMemberships();
const campaignsError = computed(() => playerCampaignsError.value ?? seatsError.value);

const isLoading = computed(() => isPendingChars.value || isPendingCampaigns.value || isPendingSeats.value);
const isNewPlayer = computed(() => playerCampaignData.value?.length === 0);
const sectionOrder = computed(() =>
  isNewPlayer.value ? (["join", "characters"] as const) : (["characters", "waiting", "join"] as const),
);

// Campaigns of mine with none of my pool characters attached. Unknown (a read
// still out or failed) is not "none": nothing is listed until both are known.
const unattached = computed(() => {
  const pool = characters.value;
  const seats = memberships.value;
  if (!pool || !seats) return [];
  return playerCampaigns.value
    .filter((c) => !pool.some((char) => char.campaign_id === c.id))
    .map((campaign) => {
      const seated = seats.find((s) => s.campaign_id === campaign.id && s.role === "player")?.party_member_id;
      return { campaign, kept: !!seated && !pool.some((char) => char.id === seated) };
    });
});
const keptSeats = computed(() => unattached.value.filter((u) => u.kept).map((u) => u.campaign));
const waitingCampaigns = computed(() => unattached.value.filter((u) => !u.kept).map((u) => u.campaign));

const campaignById = computed(() => {
  const map = new Map<string, Campaign>();
  for (const c of playerCampaigns.value) map.set(c.id, c);
  return map;
});

// Flags on the characters that sit at a table, read once for the whole list.
const { data: attachedReviews } = useCharactersContentReviews(() =>
  (characters.value ?? []).filter((c) => c.campaign_id).map((c) => c.id),
);
const waitingCounts = computed(() => pendingCountByCharacter(attachedReviews.value));

function campaignFor(id: string | null): Campaign | null {
  return id ? (campaignById.value.get(id) ?? null) : null;
}

async function playCampaign(c: Campaign) {
  campaignStore.switchToCampaign(c);
  await auth.refreshMembership(c.id);
  await router.push({ name: "play" });
}
</script>
