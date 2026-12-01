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
import { useToast } from "@/composables/useToast";
import type { PartyMember, PartyMemberUpdate } from "@/types/party.types";

const props = defineProps<{ member: PartyMember }>();

const { mutateAsync: updateMember } = useUpdatePartyMember();
const { mutateAsync: takeSpellcastingRest } = useTakeSpellcastingRest();
const toast = useToast();
const resting = ref(false);
const restDialog = ref<"short" | "long" | null>(null);

async function onRestConfirm(update: PartyMemberUpdate, hitDice: Record<string, number>) {
  const completedRest = restDialog.value;
  restDialog.value = null;
  resting.value = true;
  try {
    if (completedRest) {
      // The rest comes first: it spends the hit dice and refuses what is not there, and the healing they rolled is written only
      // once it has succeeded (a refused die must not still heal). spell_slots/resources_used are restored server-side too, and
      // RestDialog does not emit them: `update` carries only non-spell fields.
      await takeSpellcastingRest({ partyMemberId: props.member.id, rest: completedRest, hitDice });
    }
    await updateMember({ id: props.member.id, update });
  } catch (e) {
    toast.error(toast.fromError(e, "Couldn't finish the rest."));
  } finally {
    resting.value = false;
  }
}
</script>
