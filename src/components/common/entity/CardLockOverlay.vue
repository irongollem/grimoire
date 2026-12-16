<template>
  <!-- The over-quota lock, over whatever card it is laid on (which is `relative`). -->
  <div class="absolute inset-0 z-20 flex flex-col items-center justify-center gap-1.5 bg-background/80 backdrop-blur-sm">
    <IconLock class="h-4 w-4 text-muted-foreground" />
    <p class="text-label font-semibold text-muted-foreground">Locked</p>
    <RouterLink to="/billing" class="text-label text-primary/80 transition-colors hover:text-primary">
      Upgrade to access
    </RouterLink>
  </div>
</template>

<script setup lang="ts">
import { RouterLink } from "vue-router";
import { IconLock } from "@/lib/icons";
</script>
