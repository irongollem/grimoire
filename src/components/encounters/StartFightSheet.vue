<template>
  <AppModal :open="open" size="sm" align="sheet" :labelled-by="titleId" @close="emit('close')">
    <header class="border-b border-border px-5 py-4">
      <p class="text-eyebrow font-bold uppercase text-muted-foreground">Start fight</p>
      <h2 :id="titleId" class="text-balance break-words text-heading-sm font-bold text-foreground">{{ encounterName }}</h2>
    </header>

    <div class="flex flex-col gap-4 overflow-y-auto px-5 py-4">
      <div class="flex items-center justify-between gap-3">
        <span class="text-label-lg text-muted-foreground">Monsters</span>
        <span class="text-body text-foreground">Roll initiative now</span>
      </div>

      <div v-if="hasCampaign" class="flex flex-col gap-1">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <span :id="heroesId" class="text-label-lg text-muted-foreground">Heroes</span>
          <SegmentedControl
            :model-value="shared ? heroes : 'dm'"
            :options="heroOptions"
            :aria-labelledby="heroesId"
            @update:model-value="heroes = $event"
          />
        </div>
        <p v-if="!shared" class="text-caption text-muted-foreground">Players can only roll in a shared fight.</p>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-3">
        <span :id="surprisedId" class="text-label-lg text-muted-foreground">Surprised</span>
        <div role="group" :aria-labelledby="surprisedId" class="flex gap-2">
          <AppButton
            v-for="side in SIDES"
            :key="side.value"
            variant="subtle"
            surface="card"
            tone="caution"
            size="sm"
            :active="surprised.includes(side.value)"
            :aria-pressed="surprised.includes(side.value)"
            :label="side.label"
            @click="toggleSurprise(side.value)"
          />
        </div>
      </div>

      <AppCheckbox
        v-if="hasCampaign"
        :model-value="shared"
        :disabled="alreadyLive"
        label="Share with players"
        :hint="shareHint"
        @update:model-value="share = $event"
      />
    </div>

    <footer class="flex flex-col gap-3 border-t border-border px-5 py-4">
      <div class="flex justify-end gap-2">
        <AppButton variant="subtle" size="md" label="Cancel" @click="emit('close')" />
        <AppButton variant="live" size="md" label="Start round 1" @click="confirm" />
      </div>
      <p class="text-caption text-muted-foreground">Heroes and sharing are remembered per campaign. Holding Shift on Start fight skips this sheet.</p>
    </footer>
  </AppModal>
</template>

<script setup lang="ts">
/**
 * The questions asked before a fight starts (#1437): who rolls for the heroes, who is surprised and whether the table
 * sees it. It only asks; what the answers mean is `planStart`'s business.
 */
import { computed, ref, useId, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import SegmentedControl, { type SegmentedOption } from "@/components/common/controls/SegmentedControl.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import { useCampaignSession } from "@/composables/campaign/useCampaignSession";
import type { StartFightPref, StartPlan, SurpriseSide } from "@/lib/encounters/startFight";
import { sessionLabel, sessionShortLabel } from "@/lib/sessions/sessionLabel";
import { useCampaignStore } from "@/stores/campaign";
import { useAppUiStore } from "@/stores/ui/app";

const { open, encounterName, pref, alreadyLive = false } = defineProps<{
  open: boolean;
  encounterName: string;
  /** What was remembered for this campaign: the sheet opens on it. */
  pref: StartFightPref;
  alreadyLive?: boolean;
}>();

const emit = defineEmits<{ close: []; confirm: [choice: StartPlan] }>();

const SIDES: { value: SurpriseSide; label: string }[] = [
  { value: "party", label: "Party" },
  { value: "enemies", label: "Enemies" },
];

const campaign = useCampaignStore();
const appUi = useAppUiStore();
const { session } = useCampaignSession();
const titleId = useId();
const heroesId = useId();
const surprisedId = useId();

const heroes = ref<StartFightPref["heroes"]>(pref.heroes);
const share = ref(false);
const surprised = ref<SurpriseSide[]>([]);

function toggleSurprise(side: SurpriseSide) {
  surprised.value = surprised.value.includes(side) ? surprised.value.filter((s) => s !== side) : [...surprised.value, side];
}

function confirm() {
  const choice: StartPlan = { heroes: heroes.value, share: shared.value };
  emit("confirm", surprised.value.length ? { ...choice, surprised: surprised.value } : choice);
}

// Each opening starts from the remembered answers, and with nobody surprised. With no session the box starts clear: sharing would start one,
// so it takes a tick made now.
watch(
  () => open,
  (isOpen) => {
    if (!isOpen) return;
    heroes.value = pref.heroes;
    share.value = appUi.sessionRunning && pref.share;
    surprised.value = [];
  },
  { immediate: true },
);

const hasCampaign = computed(() => !!campaign.activeCampaignId);
const shared = computed(() => hasCampaign.value && (alreadyLive || share.value));

const heroOptions = computed<SegmentedOption<StartFightPref["heroes"]>[]>(() => [
  { value: "players", label: "Players roll", disabled: !shared.value },
  { value: "dm", label: "I roll" },
]);

const shareHint = computed(() => {
  if (!appUi.sessionRunning) return alreadyLive ? "This fight is already live" : "No session running. Sharing starts one";
  const row = session.value;
  if (!row) return "On while the session runs";
  return `On while ${row.number === null ? sessionLabel(row) : sessionShortLabel(row)} runs`;
});
</script>
