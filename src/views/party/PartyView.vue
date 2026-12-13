<template>
  <PageHeader title="Party Tracker" description="Track your heroes' HP, initiative, and passive skills">
    <template #title-suffix>
      <ManualHelpLink page="party-tracker" />
    </template>

    <template #actions>
      <AppButton
        v-if="auth.isDM"
        variant="subtle"
        size="md"
        surface="card"
        :icon="IconLevel"
        label="Level up"
        @click="levelGrantOpen = true"
      />
      <AppButton
        to="/party/fallen"
        variant="subtle"
        size="md"
        surface="card"
        :icon="IconNavFallen"
        label="Hall of the Fallen"
      />
      <AppButton
        variant="subtle"
        size="md"
        surface="card"
        :icon="IconBeast"
        label="Add Companion"
        @click="tracker?.openCompanionForm(null)"
      />
      <ListCreateButton to="/party/new" label="Add Hero" mobile-label="Hero" />
      <ListLayoutToggle v-model="layout" />
    </template>

    <!-- What is waiting on the DM before a character can play (#943). Renders nothing when empty. -->
    <CharacterApprovalQueue v-if="auth.isDM" class="mb-6" />

    <!-- What a character does not know that the rest of the party does (#1292 6e). The DM's alone; renders nothing when empty. -->
    <NewcomerGapsNotice v-if="auth.isDM" class="mb-6" />

    <PartyTracker ref="tracker" :layout="layout" />

    <!-- The DM's level-up tool (#1298): the same one the dashboard widget holds. -->
    <LevelGrantDialog v-if="auth.isDM" :open="levelGrantOpen" @close="levelGrantOpen = false" />

    <!-- What the next level waits on, in a campaign that levels by milestone (#1021 row 27). The DM's alone. -->
    <LevelMilestonesPanel v-if="auth.isDM && !xpLevellingEnabled" class="mt-6" />

    <!-- What the party has earned (#853, party_milestones; on screen "Deeds" since #1021 row 27, so that a milestone
         means a level) — written by the award_milestone quest consequence, or added here by hand. -->
    <PartyDeedsPanel class="mt-6" />

    <!-- Group Portrait -->
    <div class="mt-6 rounded-lg border border-border bg-card overflow-hidden">
      <div class="px-4 py-3 border-b border-border bg-muted/20 flex items-center justify-between">
        <div>
          <span class="text-label-lg font-semibold text-muted-foreground">Group Portrait</span>
          <p class="text-caption text-muted-foreground italic mt-0.5">
            Use <span class="text-label font-bold">@Party</span> in Chronicler scenes to reference this shot instead of individual portraits; saves tokens and effort.
          </p>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <input ref="uploadInput" type="file" accept="image/*" class="hidden" @change="onFileSelected" />
          <AppButton
            variant="subtle"
            size="sm"
            class="bg-muted/40"
            :disabled="generating"
            :icon="IconUpload"
            label="Upload"
            tooltip="Upload your own art"
            @click="uploadInput?.click()"
          />
          <AppButton
            v-if="isAiEnabled"
            variant="subtle"
            size="sm"
            class="bg-muted/40"
            :disabled="generating || !hasPartyMembers"
            :tooltip="!hasPartyMembers ? 'Add party members first' : groupPortraitUrl ? 'Regenerate group portrait' : 'Generate group portrait'"
            @click="generateGroupPortrait"
          >
            <template #icon><IconGenerate class="h-3.5 w-3.5" :class="generating ? 'animate-pulse' : ''" /></template>
            {{ generating ? 'Generating…' : groupPortraitUrl ? 'Regenerate' : 'Generate' }}
          </AppButton>
        </div>
      </div>

      <div v-if="isAiEnabled && hasPartyMembers && !generating" class="px-4 pt-2 flex justify-end">
        <GenerationCostBadge :credits="groupPortraitCost" :show-balance="false" />
      </div>

      <div v-if="error" class="px-4 py-2">
        <p class="text-caption text-destructive">{{ error }}</p>
      </div>

      <div v-if="shownGroupPortrait && lowArt" class="p-4 flex justify-center">
        <PortraitOnRequest :src="shownGroupPortrait" alt="Party group portrait" label="Group portrait" />
      </div>
      <div v-else-if="shownGroupPortrait" class="p-4 flex justify-center">
        <div class="relative w-full max-w-3xl">
          <img
            :src="shownGroupPortrait"
            alt="Party group portrait"
            class="w-full rounded-md object-cover"
          />
          <AiImageBadge :src="shownGroupPortrait" />
        </div>
      </div>
      <div v-else-if="!groupPortraitUrl && !generating && !lowArt" class="px-4 py-6 text-center">
        <p class="text-body text-muted-foreground italic">No group portrait yet.</p>
      </div>
      <div v-else-if="generating" class="px-4 py-6 text-center">
        <p class="text-body text-muted-foreground italic animate-pulse">Generating group portrait…</p>
      </div>
    </div>
  </PageHeader>
</template>

<script setup lang="ts">
import { ref, computed } from "vue";
import { IconBeast, IconGenerate, IconLevel, IconNavFallen, IconUpload } from '@/lib/icons';
import AiImageBadge from "@/components/common/ai/AiImageBadge.vue";
import PortraitOnRequest from "@/components/common/media/PortraitOnRequest.vue";
import { useLowArt } from "@/composables/useLowArt";
import { useHideAiArt } from "@/composables/ai/useHideAiArt";
import PageHeader from "@/components/common/list/PageHeader.vue";
import ListCreateButton from "@/components/common/list/ListCreateButton.vue";
import ListLayoutToggle from "@/components/common/list/ListLayoutToggle.vue";
import { useListLayout } from "@/composables/useListLayout";
import { useAppUiStore } from "@/stores/ui/app";
import ManualHelpLink from "@/components/common/ManualHelpLink.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import CharacterApprovalQueue from "@/components/campaign/CharacterApprovalQueue.vue";
import NewcomerGapsNotice from "@/components/party/NewcomerGapsNotice.vue";
import LevelGrantDialog from "@/components/party/LevelGrantDialog.vue";
import PartyTracker from "@/components/party/PartyTracker.vue";
import PartyDeedsPanel from "@/components/party/PartyDeedsPanel.vue";
import LevelMilestonesPanel from "@/components/party/LevelMilestonesPanel.vue";
import { useIsRuleEnabled } from "@/composables/rules/useOptionalRules";
import GenerationCostBadge from "@/components/common/ai/GenerationCostBadge.vue";
import { useCampaignStore } from "@/stores/campaign";
import { useAuthStore } from "@/stores/auth";
import { useGroupPortrait } from "@/composables/party/useGroupPortrait";

// Hidden, not disabled, while the campaign owner has AI off (the server would 403).
const campaignStore = useCampaignStore();
const auth = useAuthStore();
const xpLevellingEnabled = useIsRuleEnabled("xp_levelling");
const { lowArt } = useLowArt();

// Two remembered choices: full cards to prepare, one row per hero while a session runs. Starting a session
// never overwrites what the DM chose for prep.
const ui = useAppUiStore();
const prepLayout = useListLayout("party", "grid");
const sessionLayout = useListLayout("party-session", "rows");
const layout = computed({
  get: () => (ui.sessionRunning ? sessionLayout.value : prepLayout.value),
  set: (value) => {
    (ui.sessionRunning ? sessionLayout : prepLayout).value = value;
  },
});
const isAiEnabled = computed(() => campaignStore.isAiEnabled);

const tracker     = ref<InstanceType<typeof PartyTracker> | null>(null);
const uploadInput = ref<HTMLInputElement | null>(null);
const levelGrantOpen = ref(false);

const {
  groupPortraitUrl,
  partyMembers,
  generating,
  error,
  generateGroupPortrait,
  uploadGroupPortrait,
  groupPortraitCost,
} = useGroupPortrait();
// Hide AI art (#1178): an AI group portrait collapses the block; Upload and Generate stay.
const { shownArt } = useHideAiArt();
const shownGroupPortrait = computed(() => shownArt(groupPortraitUrl.value));
const hasPartyMembers = computed(() => (partyMembers.value?.length ?? 0) > 0);

function onFileSelected(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (file) void uploadGroupPortrait(file);
}
</script>
