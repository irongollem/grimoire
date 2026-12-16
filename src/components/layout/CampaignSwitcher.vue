<template>
  <div class="px-3 py-3 border-b border-border" v-bind="$attrs">
    <!-- The row is what the dropdown hangs from, so it spans the gear too. -->
    <div class="relative flex items-center gap-1.5">
    <!-- Active campaign + switcher — show immediately if we have a stored campaign ID,
         even before the campaigns list finishes loading -->
    <div
      v-if="campaigns.length > 0 || campaignStore.activeCampaignId"
      class="min-w-0 flex-1"
    >
      <AppButton
        variant="menu"
        size="body"
        block
        @click="open = !open"
      >
        <div
          class="h-7 w-7 rounded-md bg-primary/20 flex items-center justify-center shrink-0"
        >
          <IconNavCampaign class="h-3.5 w-3.5 text-primary" />
        </div>
        <div class="flex-1 min-w-0">
          <p
            class="text-caption font-bold text-foreground leading-tight flex items-center gap-1.5 min-w-0"
          >
            <span class="truncate">{{
              activeCampaign?.name ??
              (nameLoading ? "Loading…" : "Select Campaign")
            }}</span>
            <AppButton
              v-if="activeCampaign?.demo_source"
              as="span"
              variant="tinted"
              size="xs"
              tone="info"
              label="Demo"
              class="shrink-0"
            />
            <AppButton
              v-else-if="activeCampaign?.demo_template"
              as="span"
              variant="tinted"
              size="xs"
              tone="arcane"
              label="Template"
              class="shrink-0"
            />
          </p>
          <p
            class="text-caption-sm text-muted-foreground italic truncate leading-tight flex items-center gap-1.5"
          >
            {{
              activeCampaign
                ? (activeCampaign.setting ?? "")
                : (nameLoading ? "" : "No campaign active")
            }}
            <span
              v-if="onlineCount > 0"
              class="inline-flex items-center gap-0.5 not-italic"
            >
              <span class="h-1.5 w-1.5 rounded-full bg-tone-success shrink-0" />
              <span
                class="text-label text-ink-success"
                >{{ onlineCount }}</span
              >
            </span>
          </p>
        </div>
        <IconChevronDown
          class="h-3.5 w-3.5 text-muted-foreground shrink-0 transition-transform"
          :class="open ? 'rotate-180' : ''"
        />
      </AppButton>

      <!-- Click-outside backdrop -->
      <div v-if="open" class="fixed inset-0 z-40" @click="open = false" />

      <!-- Dropdown -->
      <div
        v-if="open"
        data-slip class="absolute left-0 right-0 top-full mt-1 z-50 bg-card border border-border rounded-md shadow-lg overflow-hidden"
      >
        <div class="py-1">
          <div
            v-for="c in campaigns"
            :key="c.id"
            class="group flex items-center gap-2 px-3 py-2 hover:bg-muted transition-colors cursor-pointer border-l-2"
            :class="c.id === activeCampaign?.id ? 'bg-primary/10 border-primary' : 'border-transparent'"
          >
            <!-- Campaign select area -->
            <button
              class="flex items-center gap-2 flex-1 min-w-0 text-left"
              @click="select(c)"
            >
              <span
                class="h-1.5 w-1.5 rounded-full shrink-0"
                :class="
                  c.id === activeCampaign?.id
                    ? 'bg-primary'
                    : 'bg-muted-foreground/30'
                "
              />
              <div class="flex-1 min-w-0">
                <p
                  class="text-caption font-semibold text-foreground flex items-center gap-1.5 min-w-0"
                >
                  <span class="truncate">{{ c.name }}</span>
                  <AppButton
                    v-if="isCoDm(c)"
                    as="span"
                    variant="tinted"
                    size="xs"
                    tone="info"
                    label="Co-DM"
                    class="shrink-0"
                  />
                  <AppButton
                    v-if="c.demo_source"
                    as="span"
                    variant="tinted"
                    size="xs"
                    tone="info"
                    label="Demo"
                    class="shrink-0"
                  />
                  <AppButton
                    v-else-if="c.demo_template"
                    as="span"
                    variant="tinted"
                    size="xs"
                    tone="arcane"
                    label="Template"
                    class="shrink-0"
                  />
                </p>
                <p
                  class="text-caption-sm text-muted-foreground italic truncate"
                >
                  {{ [c.setting, `${c.current_year} ${calendarEpoch(c)}`].filter(Boolean).join(" · ") }}
                </p>
              </div>
            </button>
            <!-- IconSettingsAlt icon — always faintly visible, full on hover -->
            <RouterLink
              class="p-1 rounded opacity-25 group-hover:opacity-100 hover:bg-muted/40 text-muted-foreground hover:text-foreground transition-all shrink-0"
              title="Campaign settings"
              :to="{ name: 'campaign-settings' }"
              @click.stop="select(c); open = false"
            >
              <IconSettingsAlt class="h-3 w-3" />
            </RouterLink>
          </div>
        </div>

        <!-- Archived campaigns -->
        <div v-if="archivedCampaigns.length > 0" class="border-t border-border py-1">
          <AppButton
            variant="menu"
            size="sm"
            block
            @click="showArchived = !showArchived"
          >
            <IconArchive class="h-3 w-3 text-muted-foreground/60" />
            <span class="text-eyebrow text-muted-foreground/60 flex-1">
              Archived ({{ archivedCampaigns.length }})
            </span>
            <IconChevronDown
              class="h-3 w-3 text-muted-foreground/60 transition-transform"
              :class="showArchived ? 'rotate-180' : ''"
            />
          </AppButton>
          <template v-if="showArchived">
            <div
              v-for="c in archivedCampaigns"
              :key="c.id"
              class="flex items-center gap-2 px-3 py-1.5"
            >
              <span class="flex-1 min-w-0">
                <p class="text-caption-sm text-muted-foreground/60 truncate">{{ c.name }}</p>
              </span>
              <button
                v-if="!isCoDm(c)"
                class="text-label text-primary/70 hover:text-primary transition-colors disabled:opacity-40 shrink-0"
                :disabled="!canCreateCampaign || isRestoring"
                :title="canCreateCampaign ? 'Restore campaign' : 'Upgrade to restore'"
                @click.stop="restore(c.id)"
              >
                Restore
              </button>
            </div>
          </template>
        </div>

        <div class="border-t border-border py-1">
          <AppButton
            variant="menu"
            size="sm"
            block
            :disabled="isClaiming"
            @click="claimForActive"
          >
            <IconDownload class="h-3.5 w-3.5 text-muted-foreground" />
            <span class="text-label-lg text-muted-foreground">
              {{ isClaiming ? "Claiming…" : "Claim unclaimed data" }}
            </span>
          </AppButton>
          <AppButton
            variant="menu"
            size="sm"
            block
            @click="startCreate"
          >
            <IconAdd class="h-3.5 w-3.5 text-muted-foreground" />
            <span class="text-label-lg text-muted-foreground"
              >New Campaign</span
            >
          </AppButton>
          <!-- Outside the campaign quota on purpose: the demo never counts, so a
               Free DM at their one-campaign limit must still be able to reach it,
               and New Campaign above sends them to the paywall instead (#912). -->
          <DemoCampaignOffer layout="menu" @loaded="onDemoLoaded" />
          <AppButton
            variant="menu"
            size="sm"
            block
            @click="showImport = true; open = false"
          >
            <IconUploadCloud class="h-3.5 w-3.5 text-muted-foreground" />
            <span class="text-label-lg text-muted-foreground">Import from backup</span>
          </AppButton>
        </div>
      </div>
    </div>

    <!-- No campaigns yet — only show after loading confirms there are truly none -->
    <div v-else-if="!campaignsLoading" class="min-w-0 flex-1 px-2 py-1">
      <p class="text-caption text-muted-foreground italic mb-2">
        No campaigns yet.
      </p>
      <AppButton
        variant="primary"
        size="sm"
        block
        :icon="IconAdd"
        label="Create Campaign"
        @click="startCreate"
      />
    </div>

      <!-- Campaign settings, where the campaign is named (#1437). No `to` while locked: a link ignores `disabled`. -->
      <AppButton
        variant="subtle"
        size="icon-sm"
        class="ml-auto shrink-0 pointer-coarse:size-11"
        :to="settingsLocked ? undefined : { name: 'campaign-settings' }"
        :disabled="settingsLocked"
        :active="route.name === 'campaign-settings'"
        :aria-current="route.name === 'campaign-settings' ? 'page' : undefined"
        :icon="settingsLocked ? IconLock : IconNavSettings"
        icon-size="md"
        aria-label="Campaign settings"
        :tooltip="settingsLocked ? 'Select a campaign to access Settings' : 'Campaign settings'"
        data-testid="campaign-settings-gear"
      />
    </div>
  </div>

  <NewCampaignModal
    v-if="newCampaignMounted"
    v-model="showModal"
    :show-claim-option="isFirstCampaign"
    @created="onCampaignCreated"
  />
  <PaywallModal v-if="paywallMounted" v-model="showPaywall" resource="campaigns" />
  <ImportBackupModal v-if="importMounted" v-model="showImport" />
</template>

<script setup lang="ts">
import { ref, computed, defineAsyncComponent, watch } from "vue";
import { useRoute } from "vue-router";
import { IconAdd, IconArchive, IconChevronDown, IconDownload, IconLock, IconNavCampaign, IconNavSettings, IconSettingsAlt, IconUploadCloud } from '@/lib/icons';
import { useLazyMount } from "@/composables/useLazyMount";
import { useOnlineOthers } from "@/components/layout/useOnlineOthers";
import { useAuthStore } from "@/stores/auth";
import {
  useDmCampaigns,
  useDmArchivedCampaigns,
  useClaimOrphanedData,
  useRestoreCampaign,
} from "@/composables/campaign/useCampaigns";
import { useCampaignStore } from "@/stores/campaign";
import { getCalendarAdapter } from "@/settings/index";
import type { Campaign } from "@/types/campaign.types";
import { useQuota } from "@/composables/billing/useQuota";
import AppButton from "@/components/common/controls/AppButton.vue";

// The card sits beside three modals at the top level, so Vue cannot pick a
// root for a caller's class on its own; the More sheet's full-bleed
// `-mx-4 mb-4` was being dropped. Hand attributes to the card explicitly.
defineOptions({ inheritAttrs: false });

const campaignStore = useCampaignStore();
const auth = useAuthStore();
const route = useRoute();
const onlineCount = useOnlineOthers();
const settingsLocked = computed(() => !campaignStore.activeCampaignId);

const { data: campaignList, isLoading: campaignsLoading } = useDmCampaigns();
const { data: archivedList } = useDmArchivedCampaigns();
const { mutateAsync: claimOrphans, isPending: isClaiming } = useClaimOrphanedData();
const { mutateAsync: restoreCampaign, isPending: isRestoring } = useRestoreCampaign();

const campaigns = computed(() => campaignList.value ?? []);
const archivedCampaigns = computed(() => archivedList.value ?? []);
const activeCampaign = computed(() => campaignStore.activeCampaign);
// The shell no longer waits for the active campaign's row (#999), so an id that
// names one of this DM's campaigns but has no row yet is "loading", not "no
// campaign": saying "Select Campaign" there would flash on every cold load. An id
// the list does not hold (a deleted campaign) still reads as nothing selected.
const nameLoading = computed(() => {
  if (campaignsLoading.value) return true;
  const activeId = campaignStore.activeCampaignId;
  return !!activeId && !activeCampaign.value && campaigns.value.some((c) => c.id === activeId);
});
const showArchived = ref(false);

// A campaign can seat several DMs (#590). One the account does not own is a
// seat it was handed: labelled, and without the owner-only archive/restore.
function isCoDm(c: Campaign): boolean {
  return auth.user !== null && c.user_id !== auth.user.id;
}

const isFirstCampaign = computed(() => campaigns.value.length === 0);

const open = ref(false);
// Deferred — the switcher sits in the always-mounted sidebar, so anything it
// imports statically is entry-chunk weight on every cold load. NewCampaignModal
// pulls CalendarEditor; ImportBackupModal pulls useCampaignBackup. Neither is
// reachable without a click, and most sessions never click.
const NewCampaignModal = defineAsyncComponent(
  () => import("@/components/campaign/NewCampaignModal.vue"),
);
const ImportBackupModal = defineAsyncComponent(
  () => import("@/components/campaign/ImportBackupModal.vue"),
);
// Only mounted once the menu is open, so the demo-status query waits for it too.
const DemoCampaignOffer = defineAsyncComponent(
  () => import("@/components/campaign/DemoCampaignOffer.vue"),
);

const showModal = ref(false);
// Async + latched (#999): PaywallModal reads the `plans` table through
// useProPricing, and it only opens when a free account hits the campaign
// quota. Mounting it eagerly cost a request on every cold DM load.
const PaywallModal = defineAsyncComponent(
  () => import("@/components/common/overlays/PaywallModal.vue"),
);
const showPaywall = ref(false);
const paywallMounted = useLazyMount(showPaywall);
const showImport = ref(false);
const newCampaignMounted = useLazyMount(showModal);
const importMounted = useLazyMount(showImport);

const { canCreate: canCreateCampaign } = useQuota("campaigns");

// Auto-select the first campaign whenever none is active. `campaigns` is
// DM-scoped, so `list[0]` is always a campaign this account actually DMs —
// unscoped, it could be one the account merely plays in, which is how the DM
// shell came up on somebody else's game. The active id is watched alongside the
// list because App.vue's lens guard can clear it after the list has arrived; on
// the list alone this would sit on "Select Campaign" until the next refetch.
watch(
  [campaigns, () => campaignStore.activeCampaignId],
  ([list, activeId]) => {
    if (list.length > 0 && !activeId) {
      campaignStore.switchToCampaign(list[0]);
    } else if (activeId && !campaignStore.activeCampaign) {
      const found = list.find((c) => c.id === activeId);
      if (found) campaignStore.switchToCampaign(found);
    }
  },
  { immediate: true },
);

function calendarEpoch(c: Campaign): string {
  return getCalendarAdapter(c.calendar_id, c.custom_calendar).epochName;
}

function select(campaign: Campaign) {
  campaignStore.switchToCampaign(campaign);
  open.value = false;
}

function startCreate() {
  open.value = false;
  if (!canCreateCampaign.value) { showPaywall.value = true; return; }
  showModal.value = true;
}

function onCampaignCreated(campaign: Campaign) {
  campaignStore.switchToCampaign(campaign);
}

function onDemoLoaded(campaign: Campaign) {
  open.value = false;
  campaignStore.switchToCampaign(campaign);
}

async function claimForActive() {
  if (!campaignStore.activeCampaignId) return;
  await claimOrphans(campaignStore.activeCampaignId);
  open.value = false;
}

async function restore(id: string) {
  await restoreCampaign(id);
  open.value = false;
}
</script>
