<!-- One page as a glyph on the rail. -->
<template>
  <RailTip>
    <!-- Locked: a `div`, so it can still be focused and say why. -->
    <AppButton
      v-if="locked"
      as="div"
      variant="ghost"
      size="icon-sm"
      class="h-9 w-11 cursor-not-allowed opacity-40"
      role="link"
      tabindex="0"
      disabled
      :icon="item.icon"
      icon-size="lg"
      :aria-label="`${name}, select a campaign first`"
    />
    <AppButton
      v-else
      v-prefetch="item.to"
      variant="ghost"
      size="icon-sm"
      fill="muted"
      class="h-9 w-11"
      :class="{ 'bg-primary/15 text-primary': active }"
      :to="item.to"
      :icon="item.icon"
      icon-size="lg"
      :aria-label="name"
      :aria-current="active ? 'page' : undefined"
    />
    <template #tip>
      <span>{{ item.label }}</span>
      <span v-if="item.beta" class="text-ink-info">Beta</span>
      <span v-if="locked" class="text-muted-foreground">Select a campaign first</span>
    </template>
  </RailTip>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useRoute } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import RailTip from "@/components/layout/RailTip.vue";
import { usePrefetchOnIntent } from "@/composables/usePrefetchOnIntent";
import type { NavItem } from "@/lib/nav";
import { useCampaignStore } from "@/stores/campaign";

const { item } = defineProps<{ item: NavItem }>();

const vPrefetch = usePrefetchOnIntent();
const route = useRoute();
const campaignStore = useCampaignStore();

const active = computed(() => route.path.startsWith(item.to));
const locked = computed(() => !!item.requiresCampaign && !campaignStore.activeCampaignId);
const name = computed(() => (item.beta ? `${item.label}, beta` : item.label));
</script>
