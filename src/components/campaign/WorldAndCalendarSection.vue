<template>
  <section class="flex flex-col gap-4" aria-label="World and calendar" data-testid="settings-world">
    <h2 class="m-0 text-label-lg font-semibold uppercase text-muted-foreground">World and calendar</h2>
    <PremiseWorld :campaign="campaign" />
    <WorldTime :populate="false" />
    <p class="m-0 text-caption text-muted-foreground">
      More about your world in <AppButton to="/canon" variant="link" size="inline" label="Canon" />.
    </p>
  </section>
</template>

<script setup lang="ts">
/**
 * The world's name and its calendar, shown in Campaign settings as well as in Canon (a new DM looks here first).
 * It is the Canon components themselves, so there is one write path and each field saves itself, as it does there;
 * only Canon's "Populate from setting" walk is left out.
 */
import AppButton from "@/components/common/controls/AppButton.vue";
import PremiseWorld from "@/components/canon/PremiseWorld.vue";
import WorldTime from "@/components/canon/WorldTime.vue";
import type { Campaign } from "@/types/campaign.types";

defineProps<{ campaign: Campaign }>();
</script>
