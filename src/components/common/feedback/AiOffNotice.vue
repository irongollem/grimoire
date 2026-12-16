<template>
  <p class="text-caption text-muted-foreground text-center">
    Generative AI is off for this campaign.
    <AppButton
      to="/campaign/settings?tab=ai"
      variant="link"
      size="inline-caption"
      label="Turn it on"
    />
  </p>
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";

/**
 * Stands in for a Generate button while the campaign's AI choice is short of
 * Everything (#1449). A DM who has never chosen would otherwise not learn the
 * generator exists: a hidden button explains nothing, and an upgrade prompt
 * names the wrong blocker now that every plan may generate with credits.
 */
</script>
