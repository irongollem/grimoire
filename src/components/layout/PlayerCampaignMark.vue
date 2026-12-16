<!-- The campaign switcher where there is no room for a name: the rail and the folded sidebar. Opens the campaigns sheet. -->
<template>
  <AppButton
    variant="primary"
    size="icon-sm"
    shape="pill"
    class="size-11 shrink-0"
    aria-haspopup="dialog"
    :ariaLabel="`Campaigns, ${campaignName}`"
    :tooltip="campaignName"
    @click="appUi.playerCampaignsOpen = true"
  >
    {{ initials }}
  </AppButton>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { campaignInitials } from "@/lib/campaignInitials";
import { useAppUiStore } from "@/stores/ui/app";

const { campaignName } = defineProps<{ campaignName: string }>();

const appUi = useAppUiStore();

const initials = computed(() => campaignInitials(campaignName));
</script>
