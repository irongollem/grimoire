<template>
  <section v-if="mine.length > 0" class="space-y-2 rounded-lg border border-border bg-card px-3 py-2.5" aria-label="Your companions">
    <div class="flex flex-wrap items-baseline justify-between gap-x-3">
      <h3 class="text-label-lg font-semibold text-foreground">Your companions</h3>
      <!-- The roster is built when a fight opens, so a switch flipped during one counts from the next. -->
      <p v-if="fighting" class="text-caption text-muted-foreground">For the next fight</p>
    </div>
    <div v-for="companion in mine" :key="companion.id" class="flex flex-wrap items-center gap-x-2.5 gap-y-1">
      <span class="min-w-0 flex-1 basis-24 truncate text-body text-foreground">{{ companion.name }}</span>
      <CompanionJoinSwitch :companion="companion" class="shrink-0" />
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from "vue";
import CompanionJoinSwitch from "@/components/player/CompanionJoinSwitch.vue";
import { useCompanions } from "@/composables/encounters/useCompanions";
import { takesPartInCombat } from "@/lib/encounters/companionCombat";

const { memberId, fighting } = defineProps<{
  /** The character the player is seated on. */
  memberId: string | null;
  /** A fight is on the panel now. */
  fighting: boolean;
}>();

const { data: companions } = useCompanions();
const mine = computed(() =>
  memberId === null
    ? []
    : (companions.value ?? []).filter((c) => c.owner_party_member_id === memberId && takesPartInCombat(c)),
);
</script>
