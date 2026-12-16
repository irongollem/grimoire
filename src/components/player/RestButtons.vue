<template>
  <RestCallNotice :called="isDeadHero(member) ? null : member.rest_called" :disabled="resting" @take="openRest" />
  <!-- On a phone the pair takes the row, as two full-width buttons. -->
  <div class="flex items-center gap-1 @max-3xl:w-full">
    <AppButton
      variant="subtle"
      size="toolbar"
      class="pointer-coarse:min-h-11 @max-3xl:flex-1"
      :icon="IconMoon"
      icon-size="xs"
      aria-label="Short rest"
      :disabled="resting"
      @click="openRest('short')"
    >
      <span class="text-label">Short rest</span>
    </AppButton>
    <AppButton
      variant="tinted"
      tone="primary"
      emphasis="soft"
      size="toolbar"
      class="pointer-coarse:min-h-11 @max-3xl:flex-1"
      :icon="IconSun"
      icon-size="xs"
      aria-label="Long rest"
      :disabled="resting"
      @click="openRest('long')"
    >
      <span class="text-label">Long rest</span>
    </AppButton>
  </div>

  <RestDialog
    :member="member"
    :mode="restDialog"
    :effective-spell-slots="member.spell_slots"
    :recharged="recharged"
    @close="restDialog = null"
    @done-recharged="recharged = []"
    @confirm="onRestConfirm"
  />

  <RestSaveDialog :open="saves !== null" :prompts="saves === null ? [] : saves" :results="saveResults" :rolling="rollingSave" @close="saves = null" @roll="rollSave" />
</template>

<script setup lang="ts">
import { IconMoon, IconSun } from '@/lib/icons';
import AppButton from "@/components/common/controls/AppButton.vue";
import RestCallNotice from "@/components/player/RestCallNotice.vue";
import RestDialog from "@/components/player/RestDialog.vue";
import RestSaveDialog from "@/components/player/RestSaveDialog.vue";
import { useCharacterRest } from "@/composables/party/useCharacterRest";
import { isDeadHero } from "@/rules/heroHp";
import type { PartyMember } from "@/types/party.types";

const props = defineProps<{ member: PartyMember }>();
const { saves, saveResults, rollingSave, resting, restDialog, recharged, openRest, rollSave, onRestConfirm } = useCharacterRest(() => props.member);
</script>
