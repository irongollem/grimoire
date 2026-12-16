<!-- The campaign on the rail: its initials, and the switcher (with its gear) in a flyout. -->
<template>
  <!-- Eager: the switcher also picks the campaign when none is active, which must not wait for a click. -->
  <RailFlyout label="Campaigns" panel-class="w-60" eager :scroll="false">
    <template #trigger="{ open, toggle }">
      <RailTip :text="tip" :disabled="open">
        <AppButton
          variant="primary"
          size="icon-sm"
          shape="pill"
          class="relative size-9"
          aria-haspopup="dialog"
          :aria-expanded="open"
          :aria-label="`Campaigns, ${tip}`"
          data-testid="rail-campaign"
          @click="toggle"
        >
          {{ initials }}
          <span
            v-if="online > 0"
            class="absolute right-0 bottom-0 size-2 rounded-full border border-card bg-tone-success"
            data-testid="rail-online"
          />
        </AppButton>
      </RailTip>
    </template>
    <CampaignSwitcher class="border-b-0" />
  </RailFlyout>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import CampaignSwitcher from "@/components/layout/CampaignSwitcher.vue";
import RailFlyout from "@/components/layout/RailFlyout.vue";
import RailTip from "@/components/layout/RailTip.vue";
import { useOnlineOthers } from "@/components/layout/useOnlineOthers";
import { campaignInitials } from "@/lib/campaignInitials";
import { useCampaignStore } from "@/stores/campaign";

const campaignStore = useCampaignStore();
const online = useOnlineOthers();

const campaign = computed(() => campaignStore.activeCampaign);
const initials = computed(() => campaignInitials(campaign.value?.name ?? "") || "?");
const tip = computed(() => {
  const active = campaign.value;
  if (!active) return "No campaign active";
  const kind = active.demo_source ? " (Demo)" : active.demo_template ? " (Template)" : "";
  return `${active.name}${kind}${online.value > 0 ? `, ${online.value} online` : ""}`;
});
</script>
