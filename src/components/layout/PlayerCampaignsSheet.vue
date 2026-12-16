<template>
  <Teleport to="body">
    <Transition name="more-panel">
      <div v-if="open" class="fixed inset-0 z-50 flex flex-col justify-end">
        <div class="absolute inset-0 bg-black/50" @click="open = false" />

        <div
          class="sheet-panel fixed inset-x-0 bottom-0 mx-auto flex max-h-[85dvh] w-full flex-col rounded-t-2xl border-t border-border bg-card px-5 pt-4 pb-[calc(2rem+env(safe-area-inset-bottom))] shadow-xl sm:max-w-lg"
          role="dialog"
          aria-label="Campaigns"
          :style="keyboardStyle"
        >
          <div class="w-10 h-1 shrink-0 rounded-full bg-muted-foreground/30 mx-auto mb-4" />

          <p class="text-label-lg font-semibold text-muted-foreground mb-3">Campaigns</p>

          <div class="min-h-0 space-y-1 overflow-y-auto mb-3">
            <AppButton
              v-for="c in campaigns"
              :key="c.id"
              variant="menu"
              size="md"
              block
              :active="c.id === campaign.activeCampaignId"
              :aria-current="c.id === campaign.activeCampaignId ? 'true' : undefined"
              class="gap-3 rounded-lg pointer-coarse:min-h-11"
              @click="switchCampaign(c)"
            >
              <template #icon>
                <span class="h-2 w-2 rounded-full shrink-0"
                  :class="c.id === campaign.activeCampaignId ? 'bg-primary' : 'bg-muted-foreground/30'" />
              </template>
              <div class="flex-1 min-w-0">
                <p class="text-caption font-semibold truncate">{{ c.name }}</p>
                <p v-if="playingLine(c.id)" class="text-caption text-muted-foreground italic truncate" data-testid="playing-line">
                  {{ playingLine(c.id) }}
                </p>
              </div>
              <span v-if="c.id === campaign.activeCampaignId" class="shrink-0 text-caption text-muted-foreground">here now</span>
              <IconChevronRight v-else class="h-4 w-4 shrink-0 text-muted-foreground" />
            </AppButton>

            <p v-if="campaigns.length === 0" class="text-body text-muted-foreground italic px-3 py-2">
              You haven't joined a campaign yet.
            </p>
          </div>

          <div class="border-t border-border pt-3 space-y-2">
            <InviteJoinForm @joined="open = false" />
            <AppButton variant="menu" size="md" block class="pointer-coarse:min-h-11" @click="startCreateCampaign">
              <template #icon><IconAdd class="h-4 w-4 text-muted-foreground shrink-0" /></template>
              <span class="text-label-lg font-semibold text-muted-foreground">New Campaign</span>
            </AppButton>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>

  <NewCampaignModal
    v-if="newCampaignMounted"
    v-model="showNewCampaignModal"
    @created="onCampaignCreated"
  />
  <PaywallModal v-model="showCampaignPaywall" resource="campaigns" />
</template>

<script setup lang="ts">
/**
 * The player's campaign list as a bottom sheet: each campaign with the character
 * played there, the invite box, and New Campaign. Opened through
 * `useAppUiStore().playerCampaignsOpen`; everything it reads is read here, so
 * none of it costs a request until the sheet is first opened.
 */
import { computed, defineAsyncComponent, ref } from "vue";
import { useRouter } from "vue-router";
import { useTableUiStore } from "@/aiTable/public/table";
import { IconAdd, IconChevronRight } from "@/lib/icons";
import InviteJoinForm from "@/components/player/InviteJoinForm.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import PaywallModal from "@/components/common/overlays/PaywallModal.vue";
import { useLazyMount } from "@/composables/useLazyMount";
import { useModeSwitch } from "@/composables/useModeSwitch";
import { useKeyboardSheet } from "@/composables/useKeyboardSheet";
import { useMyMemberships } from "@/composables/campaign/useCampaignMembers";
import { useCharacterPool } from "@/composables/party/useCharacterPool";
import { useParty } from "@/composables/party/useParty";
import { useQuota } from "@/composables/billing/useQuota";
import { usePlayerCampaigns } from "@/composables/campaign/useCampaigns";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import type { Campaign } from "@/types/campaign.types";

const open = defineModel<boolean>("open", { required: true });

const auth = useAuthStore();
const campaign = useCampaignStore();
const tableUi = useTableUiStore();
const router = useRouter();
const { switchMode } = useModeSwitch();

// Deferred here too, and it must stay that way: CampaignSwitcher also defers
// this modal, and a single static importer anywhere drags it back into the
// entry chunk for everyone — that is exactly the ineffective-dynamic-import
// trap #593 was filed for.
const NewCampaignModal = defineAsyncComponent(
  () => import("@/components/campaign/NewCampaignModal.vue"),
);

const showNewCampaignModal = ref(false);
const newCampaignMounted = useLazyMount(showNewCampaignModal);
const showCampaignPaywall = ref(false);

// The player lens lists the campaigns this account *plays in* — never one it
// DMs. The sheet used to list every campaign RLS returned and badge each one
// DM or Player, which let the player shell hand you sideways into a campaign
// the other lens owns (#729 says the mode decides which campaigns are in view).
const { data: campaignList } = usePlayerCampaigns();
const campaigns = computed(() => campaignList.value ?? []);
const { canCreate: canCreateCampaign } = useQuota("campaigns");

// ── Who is played where ───────────────────────────────────────────────────
const { data: memberships } = useMyMemberships();
const { data: pool, isPending: poolPending } = useCharacterPool();
// A character looked after for someone else is not in the pool; the active campaign's party has it.
const { data: party } = useParty();

/** Null while it cannot be told yet, so a row never claims "no character" about one still loading. */
function playingLine(campaignId: string): string | null {
  if (!memberships.value) return null;
  const seat = memberships.value.find((m) => m.campaign_id === campaignId)?.party_member_id;
  if (!seat) return "No character yet";
  const known =
    pool.value?.find((m) => m.id === seat) ??
    (campaignId === campaign.activeCampaignId ? party.value?.find((m) => m.id === seat) : undefined);
  if (known) return `Playing ${known.name}`;
  return poolPending.value ? null : "Playing a character";
}

const { sheetStyle: keyboardStyle } = useKeyboardSheet();

// A DM playing a character reaches this sheet too. The seat belongs to the
// campaign being left, and the list is campaigns played in, so picking one ends
// the play-as and makes them that campaign's player. The mode goes first, for
// the same reason as in onCampaignCreated.
async function switchCampaign(c: Campaign) {
  open.value = false;
  const wasPlayingAs = tableUi.playingAs;
  if (wasPlayingAs) {
    await switchMode("player", { navigate: false });
    tableUi.exitTablePlay(); // switchMode does nothing when the mode is already "player"
  }
  campaign.switchToCampaign(c);
  await auth.refreshMembership(c.id);
  if (wasPlayingAs) await router.push({ name: "play" });
}

function startCreateCampaign() {
  open.value = false;
  if (!canCreateCampaign.value) { showCampaignPaywall.value = true; return; }
  showNewCampaignModal.value = true;
}

// Creating a campaign from the player shell makes you its DM, so it is a lens
// change and has to go through useModeSwitch — pushing at /dashboard while the
// mode ref still said "player" only got the router guard to bounce you back to
// /play/home with a DM campaign active under the player lens. Mode first, then
// the campaign: switchMode swaps the per-mode memory, so hydrating the new
// campaign before it would file it under the lens being left.
async function onCampaignCreated(c: Campaign) {
  await switchMode("dm", { navigate: false });
  campaign.switchToCampaign(c);
  await auth.refreshMembership(c.id);
  await router.push({ name: "dashboard" });
}
</script>

<style scoped>
.more-panel-enter-active,
.more-panel-leave-active {
  transition: opacity 0.2s ease;
}
.more-panel-enter-from,
.more-panel-leave-to {
  opacity: 0;
}
.more-panel-enter-active .sheet-panel,
.more-panel-leave-active .sheet-panel {
  transition: transform 0.25s ease;
}
.more-panel-enter-from .sheet-panel,
.more-panel-leave-to .sheet-panel {
  transform: translateY(100%);
}
</style>
