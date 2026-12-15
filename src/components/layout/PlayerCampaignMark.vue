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
import { useAppUiStore } from "@/stores/ui/app";

const { campaignName } = defineProps<{ campaignName: string }>();

const appUi = useAppUiStore();

/** "The Kind Country" is KC: a leading article says nothing about which campaign this is. */
const initials = computed(() => {
  const words = campaignName.split(/\s+/).filter(Boolean);
  const telling = words.length > 1 && /^(the|an?)$/i.test(words[0]) ? words.slice(1) : words;
  return telling
    .slice(0, 2)
    .map((word) => Array.from(word)[0].toUpperCase())
    .join("");
});
</script>
