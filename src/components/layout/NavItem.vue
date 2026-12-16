<template>
  <!-- Disabled: requires a campaign but none is active -->
  <div
    v-if="disabled"
    class="flex items-center gap-3 rounded-md px-3 text-body leading-tight text-muted-foreground/40 cursor-not-allowed select-none"
    :class="padding"
    aria-disabled="true"
    :title="`Select a campaign to access ${item.label}`"
  >
    <component :is="item.icon" class="h-5 w-5 shrink-0" />
    <span class="min-w-0">
      <span class="block truncate">{{ item.label }}</span>
      <span v-if="item.plain" class="block truncate text-caption-sm leading-tight">{{ item.plain }}</span>
    </span>
    <AppButton v-if="item.beta" as="span" variant="tinted" size="xs" tone="info" emphasis="outline" label="Beta" />
    <IconLock class="h-3 w-3 ml-auto shrink-0 opacity-50" />
  </div>

  <!-- Normal -->
  <RouterLink
    v-else
    v-prefetch="item.to"
    :to="item.to"
    class="flex items-center gap-3 rounded-md px-3 text-body leading-tight transition-colors duration-150"
    :class="[
      padding,
      isActive ? 'nav-link-active' : 'text-muted-foreground hover:text-foreground hover:bg-muted',
    ]"
    :aria-current="isActive ? 'page' : undefined"
    @click="emit('navigate')"
  >
    <component :is="item.icon" class="h-5 w-5 shrink-0" />
    <span class="min-w-0">
      <span class="block truncate">{{ item.label }}</span>
      <span v-if="item.plain" class="block truncate text-caption-sm leading-tight">{{ item.plain }}</span>
    </span>
    <AppButton v-if="item.beta" as="span" variant="tinted" size="xs" tone="info" emphasis="outline" label="Beta" />
  </RouterLink>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useRoute } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconLock } from '@/lib/icons';
import { useCampaignStore } from "@/stores/campaign";
import { navItemClaims, type NavItem } from "@/lib/nav";

import { usePrefetchOnIntent } from "@/composables/usePrefetchOnIntent";

const props = defineProps<{ item: NavItem }>();
const emit = defineEmits<{ navigate: [] }>();

const vPrefetch = usePrefetchOnIntent();
const route = useRoute();
const campaignStore = useCampaignStore();

const isActive = computed(() => navItemClaims(props.item, route.path));
// About 30px for one line and 34px for two, so Run, World and two folded headers fit a laptop (#1437).
const padding = computed(() => (props.item.plain ? "py-0.5" : "py-1.25"));
const disabled = computed(
  () => !!props.item.requiresCampaign && !campaignStore.activeCampaignId,
);
</script>
