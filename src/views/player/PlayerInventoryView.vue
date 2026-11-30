<template>
  <div class="space-y-6 pb-8">
    <CharacterInventory :member-id="memberId" />
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import CharacterInventory from "@/components/inventory/CharacterInventory.vue";
import { useAuthStore } from "@/stores/auth";
import { useTableUiStore } from "@/aiTable/public/table";

// The DM reaches another character's pack from the Inventory tab on /party/:id, not here.
const auth = useAuthStore();
const tableUi = useTableUiStore();
const memberId = computed(() =>
  tableUi.playingAsMemberId ?? auth.linkedPartyMemberId,
);
</script>
