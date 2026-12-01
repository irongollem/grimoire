<template>
  <div class="flex items-center gap-1">
    <AppButton
      variant="subtle"
      size="toolbar"
      :icon="IconMoon"
      icon-size="xs"
      tooltip="Short Rest"
      aria-label="Rest"
      :disabled="resting"
      @click="restDialog = 'short'"
    >
      <span class="text-label">Rest</span>
    </AppButton>
    <AppButton
      variant="tinted"
      tone="primary"
      emphasis="soft"
      size="toolbar"
      :icon="IconSun"
      icon-size="xs"
      tooltip="Long Rest"
      aria-label="Sleep"
      :disabled="resting"
      @click="restDialog = 'long'"
    >
      <span class="text-label">Sleep</span>
    </AppButton>
  </div>

  <RestDialog
    :member="member"
    :mode="restDialog"
    :effective-spell-slots="member.spell_slots"
    @close="restDialog = null"
    @confirm="onRestConfirm"
  />
</template>

<script setup lang="ts">
import { ref } from "vue";
import { IconMoon, IconSun } from '@/lib/icons';
import AppButton from "@/components/common/controls/AppButton.vue";
import RestDialog from "@/components/player/RestDialog.vue";
import { useTakeSpellcastingRest, useUpdatePartyMember } from "@/composables/party/useParty";
import type { PartyMember, PartyMemberUpdate } from "@/types/party.types";

const props = defineProps<{ member: PartyMember }>();

const { mutateAsync: updateMember } = useUpdatePartyMember();
const { mutateAsync: takeSpellcastingRest } = useTakeSpellcastingRest();
const resting = ref(false);
const restDialog = ref<"short" | "long" | null>(null);

async function onRestConfirm(update: PartyMemberUpdate) {
  const completedRest = restDialog.value;
  restDialog.value = null;
  resting.value = true;
  try {
    if (completedRest) {
      // spell_slots/class_resources are restored server-side by takeSpellcastingRest,
      // and RestDialog no longer emits them — update carries only non-spell fields.
      await updateMember({ id: props.member.id, update });
      await takeSpellcastingRest({ partyMemberId: props.member.id, rest: completedRest });
    } else {
      await updateMember({ id: props.member.id, update });
    }
  } finally {
    resting.value = false;
  }
}
</script>
