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
            :model-value="testRun ? 'dm' : heroes"
            :options="heroOptions"
            :aria-labelledby="heroesId"
            @update:model-value="heroes = $event"
          />
        </div>
        <p v-if="testRun" class="text-caption text-muted-foreground">Players can't roll in a test run.</p>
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

      <StartFightSessionLine v-if="hasCampaign" v-model:test-run="testRunTicked" :running="isRunning" />
    </div>

    <footer class="flex flex-col gap-3 border-t border-border px-5 py-4">
      <div class="flex justify-end gap-2">
        <AppButton variant="subtle" size="md" label="Cancel" @click="emit('close')" />
        <AppButton variant="live" size="md" label="Start round 1" @click="confirm" />
      </div>
      <p class="text-caption text-muted-foreground">Who rolls for the heroes is remembered per campaign. Holding Shift on Start fight skips this sheet.</p>
    </footer>
  </AppModal>
</template>

<script setup lang="ts">
/**
 * The questions asked before a fight starts (#1437): who rolls for the heroes, who is surprised and, with no session
 * running, whether this is a test run. It only asks; what the answers mean is `planStart`'s business.
 */
import { computed, ref, useId, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import SegmentedControl, { type SegmentedOption } from "@/components/common/controls/SegmentedControl.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import StartFightSessionLine from "@/components/encounters/StartFightSessionLine.vue";
import { useCampaignSession } from "@/composables/campaign/useCampaignSession";
import type { StartFightPref, StartPlan } from "@/lib/encounters/startFight";
import type { SurpriseSide } from "@/rules/fight/surprise";
import { useCampaignStore } from "@/stores/campaign";

const { open, encounterName, pref } = defineProps<{
  open: boolean;
  encounterName: string;
  /** What was remembered for this campaign: the sheet opens on it. */
  pref: StartFightPref;
}>();

const emit = defineEmits<{ close: []; confirm: [choice: StartPlan] }>();

const SIDES: { value: SurpriseSide; label: string }[] = [
  { value: "party", label: "Party" },
  { value: "enemies", label: "Enemies" },
];

const campaign = useCampaignStore();
const { isRunning } = useCampaignSession();
const titleId = useId();
const heroesId = useId();
const surprisedId = useId();

const heroes = ref<StartFightPref["heroes"]>(pref.heroes);
const testRunTicked = ref(false);
const surprised = ref<SurpriseSide[]>([]);

function toggleSurprise(side: SurpriseSide) {
  surprised.value = surprised.value.includes(side) ? surprised.value.filter((s) => s !== side) : [...surprised.value, side];
}

function confirm() {
  emit("confirm", {
    heroes: testRun.value || !hasCampaign.value ? "dm" : heroes.value,
    ...(testRun.value && { testRun: true }),
    ...(surprised.value.length && { surprised: surprised.value }),
  });
}

// Each opening starts from the remembered answer, with nobody surprised and no test run.
watch(
  () => open,
  (isOpen) => {
    if (!isOpen) return;
    heroes.value = pref.heroes;
    testRunTicked.value = false;
    surprised.value = [];
  },
  { immediate: true },
);

const hasCampaign = computed(() => !!campaign.activeCampaignId);
// A session started elsewhere while the sheet is open takes the test run off the table.
const testRun = computed(() => hasCampaign.value && !isRunning.value && testRunTicked.value);

const heroOptions = computed<SegmentedOption<StartFightPref["heroes"]>[]>(() => [
  { value: "players", label: "Players roll", disabled: testRun.value },
  { value: "dm", label: "I roll" },
]);
</script>
