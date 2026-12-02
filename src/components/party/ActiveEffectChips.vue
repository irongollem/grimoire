<template>
  <!-- `contents`, so each chip flows in the row it is put in, and nothing on the character leaves no empty box. -->
  <div class="contents">
    <span
      v-for="entry in entries"
      :key="entry.id"
      class="inline-flex items-center gap-1 rounded-full border border-tone-arcane/30 bg-tone-arcane/10 px-2.5 py-0.5 text-label-lg text-ink-arcane"
      :title="mode === 'name' ? undefined : tipOf(entry)"
    >
      {{ entry.label }}
      <AppButton v-if="mode === 'end'" variant="link" tone="arcane" size="inline-xs" label="End" :disabled="isEnding" :tooltip="`End ${entry.label}`" @click="end(entry)" />
    </span>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { describePassive } from "@/components/features/mechanics/passiveKinds";
import { useEndActiveEffect } from "@/composables/party/useParty";
import { useToast } from "@/composables/useToast";
import { activeEffectsOf, effectsOfEntry, endsText } from "@/rules/activeEffects";
import type { ActiveEffect, PartyMember } from "@/types/party.types";

/**
 * What lasts on a character (#911 wave 10), one chip each, where its conditions show. `end`: the character's player or its DM, who may put an
 * end to it, and sees when it ends and what it does; `detail`: the same without the button (the Hearth); `name`: anyone else's character, the
 * names alone. The database decides who may end one (`end_active_effect`), so a refused End is told, not hidden.
 */
const { member, mode } = defineProps<{ member: Pick<PartyMember, "id" | "active_effects">; mode: "end" | "detail" | "name" }>();

const entries = computed(() => activeEffectsOf(member));
const { mutateAsync: endEffect, isPending: isEnding } = useEndActiveEffect();
const toast = useToast();

function tipOf(entry: ActiveEffect): string {
  const lines = effectsOfEntry(entry).map(describePassive);
  return [endsText(entry.ends), ...lines].join(". ");
}

async function end(entry: ActiveEffect): Promise<void> {
  try {
    await endEffect({ memberId: member.id, effectId: entry.id });
  } catch (error) {
    toast.error(toast.fromError(error));
  }
}
</script>
