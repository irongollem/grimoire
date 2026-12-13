<template>
  <div v-if="isError" class="rounded-lg border border-destructive/40 px-3 py-2 flex flex-wrap items-center gap-2">
    <span class="text-body text-destructive">The party could not be loaded.</span>
    <AppButton variant="subtle" size="sm" label="Retry" @click="refetch()" />
  </div>

  <section v-else-if="party?.length" aria-label="Party actions" class="rounded-lg border border-border bg-card p-3 space-y-2">
    <div class="flex flex-wrap items-center gap-2">
      <AppButton variant="subtle" size="sm" :icon="IconSun" label="Long rest" :disabled="blocked" @click="resting = 'long'" />
      <AppButton variant="subtle" size="sm" :icon="IconMoon" label="Short rest" :disabled="blocked" @click="resting = 'short'" />
      <AppButton v-if="xpLevelling" variant="subtle" size="sm" label="Award XP" :disabled="blocked" @click="awarding = true" />
    </div>
    <p v-if="testRunning" class="text-caption text-muted-foreground">A test run is on. Nothing is written to sheets.</p>

    <ul v-if="waiting.length" class="space-y-1" aria-label="Heroes still to take a called rest">
      <li v-for="hero in waiting" :key="hero.id" class="flex flex-wrap items-center gap-2" :data-waiting="hero.id">
        <span class="mr-auto text-body text-foreground">Waiting for {{ hero.name || "Unnamed" }} ({{ hero.rest_called }} rest)</span>
        <AppButton variant="subtle" size="sm" label="Take it for them" :disabled="blocked" @click="openFor(hero)" />
        <AppButton variant="ghost" size="sm" label="Cancel" :disabled="blocked" @click="rests.cancelCall([hero])" />
      </li>
    </ul>

    <PartyRestDialog
      :rest="resting"
      :heroes="party"
      :preset="preset"
      :slow-healing="slowHealing"
      @close="resting = null"
      @long-rest="run($event, rests.longRest)"
      @call-short="run($event, (m) => rests.callRest(m, 'short'))"
      @rest-now="run($event, (m) => rests.restNow(m, 'short'))"
    />

    <PartyXpAward v-if="xpLevelling" :open="awarding" :party="party" :preset="preset" @close="awarding = false" />

    <RestDialog
      v-if="forHero"
      :key="forHero.id"
      :member="forHero"
      :mode="forMode"
      :effective-spell-slots="forHero.spell_slots"
      @close="closeFor"
      @confirm="onTakeFor"
    />

    <RestSaveDialog
      :open="rests.pendingSave.value !== null"
      :title="`${rests.pendingSave.value?.member.name ?? 'A hero'}: this rest calls for a save`"
      :prompts="rests.pendingSave.value?.prompts ?? []"
      :results="rests.saveResults.value"
      :rolling="rests.rollingSave.value"
      @close="rests.closeSaves()"
      @roll="rests.rollSave"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import RestDialog from "@/components/player/RestDialog.vue";
import RestSaveDialog from "@/components/player/RestSaveDialog.vue";
import { useTestRun } from "@/composables/encounters/useTestRun";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { usePartyRest } from "@/composables/party/usePartyRest";
import { useIsRuleEnabled } from "@/composables/rules/useOptionalRules";
import { IconMoon, IconSun } from "@/lib/icons";
import type { PartyMember } from "@/types/party.types";
import PartyRestDialog from "./PartyRestDialog.vue";
import PartyXpAward from "./PartyXpAward.vue";

/** The party-wide actions: rests and experience, and who has yet to take a rest the DM called. */
const { selectedIds = [] } = defineProps<{
  /** The roster's picked heroes, ticked in each dialog; everyone when none are picked. */
  selectedIds?: readonly string[];
}>();

const { data: party, isError, refetch } = useActiveParty();
const rests = usePartyRest();
const xpLevelling = useIsRuleEnabled("xp_levelling");
const slowHealing = useIsRuleEnabled("slow_natural_healing");
const testRun = useTestRun();
const testRunning = computed(() => testRun.active());
const blocked = computed(() => testRunning.value || rests.busy.value);

const preset = computed(() => {
  const ids = (party.value ?? []).map((m) => m.id);
  const picked = ids.filter((id) => selectedIds.includes(id));
  return picked.length ? picked : ids;
});

const resting = ref<"short" | "long" | null>(null);
const awarding = ref(false);

function run(members: PartyMember[], action: (members: PartyMember[]) => Promise<void>) {
  resting.value = null;
  void action(members);
}

const waiting = computed(() => (party.value ?? []).filter((m) => m.rest_called));

const forId = ref<string | null>(null);
const forMode = ref<"short" | "long" | null>(null);
const forHero = computed(() => party.value?.find((m) => m.id === forId.value) ?? null);

function openFor(hero: PartyMember) {
  forId.value = hero.id;
  forMode.value = hero.rest_called ?? null;
}

function closeFor() {
  forId.value = null;
  forMode.value = null;
}

// The hero took the rest on their own sheet while this dialog was open.
watch(
  () => forHero.value?.rest_called,
  (called) => {
    if (forMode.value !== null && !called) closeFor();
  },
);

function onTakeFor(hitDice: Record<string, number>, healing: number | "full") {
  const hero = forHero.value;
  const mode = forMode.value;
  closeFor();
  if (hero && mode) void rests.takeFor(hero, mode, { hitDice, healing });
}
</script>
