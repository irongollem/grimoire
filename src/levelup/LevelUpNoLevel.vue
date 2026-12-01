<template>
  <div class="rounded-lg border border-border bg-card p-6 text-center space-y-3" data-testid="no-level-to-spend">
    <p class="text-body text-muted-foreground">
      No level to spend.
      <template v-if="member.campaign_id">Your DM hands out levels.</template>
      <template v-else>{{ member.name }} is in no campaign, so its owner gives it levels.</template>
    </p>
    <AppButton
      v-if="!member.campaign_id"
      variant="primary"
      size="body"
      label="Take a level"
      :loading="isPending"
      @click="takeLevel"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * What the level-up shows for a character holding no level. A level is a grant, never a button on the sheet: the DM
 * hands them out. A character in no campaign has no DM, so its owner takes a level here (`grant_levels` allows it).
 */
import AppButton from "@/components/common/controls/AppButton.vue";
import { useGrantLevels } from "@/composables/party/useLevelGrants";
import { useToast } from "@/composables/useToast";
import type { PartyMember } from "@/types/party.types";

const { member } = defineProps<{ member: Pick<PartyMember, "id" | "name" | "campaign_id"> }>();

const { mutateAsync, isPending } = useGrantLevels();
const toast = useToast();

async function takeLevel() {
  try {
    await mutateAsync({ memberId: member.id });
  } catch (e) {
    toast.error(toast.fromError(e, "Couldn't take a level."));
  }
}
</script>
