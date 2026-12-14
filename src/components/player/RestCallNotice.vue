<template>
  <CautionNotice v-if="called" class="flex w-full basis-full flex-wrap items-center justify-between gap-2">
    <span>Your DM called a {{ called }} rest</span>
    <AppButton
      variant="primary"
      size="sm"
      :disabled="disabled"
      :label="called === 'short' ? 'Take short rest' : 'Take long rest'"
      @click="emit('take', called)"
    />
  </CautionNotice>
</template>

<script setup lang="ts">
import type { PartyMember } from "@/types/party.types";
import AppButton from "@/components/common/controls/AppButton.vue";
import CautionNotice from "@/components/common/feedback/CautionNotice.vue";

/** A rest the DM called that this character has not taken (`party_members.rest_called`). */
const { called = null, disabled = false } = defineProps<{ called: PartyMember["rest_called"]; disabled?: boolean }>();
const emit = defineEmits<{ take: [mode: "short" | "long"] }>();
</script>
