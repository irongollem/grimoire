<template>
  <div class="flex flex-col border-t border-border/60 pt-2">
    <AppButton
      variant="link"
      size="inline"
      class="self-start"
      label="Abilities, saves, skills and senses"
      :icon-right="IconChevronDown"
      :aria-expanded="open"
      data-testid="panel-details-toggle"
      @click="open = !open"
    />
    <Transition v-bind="drawerTransition()">
      <div v-show="open" class="flex flex-col gap-2 pt-2" data-testid="panel-details">
        <slot />
      </div>
    </Transition>
  </div>
</template>

<script lang="ts">
import { ref } from "vue";

// Shared by every instance: the drawer stays as the DM left it as the panel moves from creature to creature.
const open = ref(false);
</script>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconChevronDown } from "@/lib/icons";
import { drawerTransition } from "@/lib/motion";
</script>
