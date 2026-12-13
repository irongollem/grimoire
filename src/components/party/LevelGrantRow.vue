<template>
  <li class="flex flex-wrap items-center gap-3 px-4 py-2.5" data-testid="level-grant-row">
    <div v-if="!lowArt" class="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-secondary">
      <FocalImage
        :src="portrait.src"
        :focal-point="portrait.focalPoint"
        format="token"
        :alt="portrait.alt"
        :placeholder="placeholderUrl('character')"
        record
      />
    </div>
    <div class="min-w-0 flex-1">
      <p class="truncate text-heading-xs font-semibold text-foreground">
        <DashboardName kind="party_member" :id="member.id" :name="member.name" class="text-heading-xs font-semibold text-foreground" />
      </p>
      <p class="truncate text-caption italic text-muted-foreground">{{ line }}</p>
      <p v-if="note" class="text-caption" :class="held ? 'font-semibold text-primary' : 'text-muted-foreground'">{{ note }}</p>
    </div>
    <div class="flex shrink-0 flex-wrap items-center gap-1.5">
      <AppButton
        v-if="held"
        variant="ghost"
        size="sm"
        label="Take back"
        :disabled="busy"
        @click="takeBack"
      />
      <AppButton
        v-if="catchUp > 1"
        variant="subtle"
        size="sm"
        surface="card"
        :label="`Bring to level ${partyLevel}`"
        :disabled="busy"
        @click="give(catchUp)"
      />
      <AppButton
        v-if="!atCap"
        variant="subtle"
        size="sm"
        surface="card"
        label="Give a level"
        :disabled="busy"
        @click="give(1)"
      />
    </div>
  </li>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import FocalImage from "@/components/common/media/FocalImage.vue";
import DashboardName from "@/components/dashboard/DashboardName.vue";
import { useGrantLevels, useTakeBackLevel } from "@/composables/party/useLevelGrants";
import { useLevelUp } from "@/composables/party/useLevelUp";
import { useConfirm } from "@/composables/useConfirm";
import { useLowArt } from "@/composables/useLowArt";
import { useToast } from "@/composables/useToast";
import { placeholderUrl } from "@/lib/placeholderFocalPoints";
import { formPortrait } from "@/lib/wildshapePortrait";
import { grantNote, levelsBehindParty, MAX_CHARACTER_LEVEL } from "@/rules/levelReadiness";
import { useCampaignStore } from "@/stores/campaign";
import type { PartyMember } from "@/types/party.types";

/**
 * One character in the level-up tool (#1298): who it is, what state its levels are in, and the DM's actions on it.
 * "Give a level" always; "Bring to level N" when the party is more than one level ahead; "Take back" only while a
 * level is held and not spent.
 */
const { member, classLabel } = defineProps<{ member: PartyMember; classLabel: string }>();

const { lowArt } = useLowArt();
const campaign = useCampaignStore();
const { confirm } = useConfirm();
const toast = useToast();
const grant = useGrantLevels();
const takeBackMutation = useTakeBackLevel();
const { earned } = useLevelUp(() => member);

const portrait = computed(() => formPortrait(member, null, null));
const held = computed(() => member.unspent_levels > 0);
const atCap = computed(() => member.level >= MAX_CHARACTER_LEVEL);
const partyLevel = computed(() => campaign.activeCampaign?.party_level ?? null);
const behind = computed(() => levelsBehindParty({ level: member.level, partyLevel: partyLevel.value }));
/** How many levels bring the character up to the party level, never past the cap. */
const catchUp = computed(() => Math.min(behind.value, MAX_CHARACTER_LEVEL - member.level));
const note = computed(() => grantNote({ unspent: member.unspent_levels, earned: earned.value, behind: behind.value, partyLevel: partyLevel.value }));
const line = computed(() => [classLabel === "" ? null : classLabel, `Level ${member.level}`].filter((part) => part !== null).join(" · "));
const busy = computed(() => grant.isPending.value || takeBackMutation.isPending.value);

async function give(count: number) {
  try {
    await grant.mutateAsync({ memberId: member.id, count });
    toast.success(count === 1 ? `${member.name} was given a level.` : `${member.name} was given ${count} levels.`);
  } catch (error) {
    toast.error(toast.fromError(error, "Could not give the level."));
  }
}

async function takeBack() {
  const ok = await confirm(`Take back the level ${member.name} has not spent yet?`, {
    title: "Take back a level",
    confirmLabel: "Take back",
    danger: true,
  });
  if (!ok) return;
  try {
    await takeBackMutation.mutateAsync(member.id);
    toast.success(`A level was taken back from ${member.name}.`);
  } catch (error) {
    toast.error(toast.fromError(error, "Could not take the level back."));
  }
}
</script>
