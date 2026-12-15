<template>
  <div class="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
    <div v-if="error" class="flex max-w-md flex-col items-center gap-3" role="alert">
      <p class="text-balance text-body text-muted-foreground">{{ error }}</p>
      <div class="flex gap-2">
        <AppButton variant="subtle" size="md" label="Back to the encounter" @click="leave" />
        <AppButton variant="live" size="md" label="Try again" @click="retry" />
      </div>
    </div>
    <div v-else-if="starting" class="flex flex-col items-center gap-3" role="status">
      <BannerLoader class="h-8" />
      <p class="text-body text-muted-foreground">Starting the fight…</p>
    </div>
    <StartFightSheet
      :open="!starting && error === null"
      :encounter-name="encounterName"
      :pref="remembered"
      @close="leave"
      @confirm="onConfirm"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * The runner before round 1 (#1437): there is no lobby, only the Start fight sheet and the start itself. A plan
 * arriving as `?start=` runs at once. The order is the session (not for a test run), then the Dungeon Master's rolls
 * for blank initiatives, then the `start` command; each step happens only if the one before it did.
 */
import { onUnmounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import BannerLoader from "@/components/brand/BannerLoader.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import StartFightSheet from "@/components/encounters/StartFightSheet.vue";
import { ensureCampaignSession } from "@/composables/campaign/useCampaignSession";
import { useHeroesWhoRoll } from "@/composables/encounters/useHeroesWhoRoll";
import { useStartFightPref } from "@/composables/encounters/useStartFightPref";
import { useSessionStartTarget } from "@/composables/sessions/useSessionStartTarget";
import { useToast } from "@/composables/useToast";
import { failureLine, type FightLifecycleCommand } from "@/lib/encounters/fightWire";
import { readStartQuery, type StartPlan } from "@/lib/encounters/startFight";
import { toSurprise } from "@/rules/fight/surprise";
import { useCampaignStore } from "@/stores/campaign";
import { useEncounterRunStore } from "@/stores/encounterRun";

/** How long a read may take before the start is called off, with a way to try again. */
const READ_TIMEOUT_MS = 10_000;
/** How long to wait to learn who is online. After it the DM rolls for every hero, as when nobody is. */
const PRESENCE_TIMEOUT_MS = 5_000;

const { encounterId, encounterName, ready, send } = defineProps<{
  encounterId: string;
  encounterName: string;
  /** The fight's row and the party are read; the DM's roll for a hero reads their sheet. */
  ready: boolean;
  send: (command: Extract<FightLifecycleCommand, { type: "start" }>) => Promise<void>;
}>();

const route = useRoute();
const router = useRouter();
const store = useEncounterRunStore();
const campaign = useCampaignStore();
const toast = useToast();
const heroesWhoRoll = useHeroesWhoRoll();
const target = useSessionStartTarget();
const { remembered, planFromChoice } = useStartFightPref();

const starting = ref(false);
const error = ref<string | null>(null);
let lastPlan: StartPlan | null = null;
let gone = false;
onUnmounted(() => {
  gone = true;
});

/** True as soon as `test` holds; false when it still does not after `ms`. */
function until(test: () => boolean, ms: number): Promise<boolean> {
  if (test()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const finish = (held: boolean) => {
      clearTimeout(timer);
      stop();
      resolve(held);
    };
    const stop = watch(test, (held) => {
      if (held) finish(true);
    });
    const timer = setTimeout(() => finish(false), ms);
  });
}

/** The open session's id, starting one when there is none; null for a fight no player is to see. */
async function joinSession(plan: StartPlan): Promise<string | null> {
  const campaignId = campaign.activeCampaignId;
  if (plan.testRun || !campaignId) return null;
  // A half-read log could start a new session on an evening that already has one planned.
  if (!(await until(() => target.ready, READ_TIMEOUT_MS))) throw new Error("Your session log could not be read. Check your connection.");
  const session = await ensureCampaignSession(campaignId, target.options);
  // Said out loud: a running session is what makes reveals announce themselves to players (#758).
  if (session.started) toast.info("Session started. Reveals now announce to your players.");
  return session.id;
}

/** The heroes left blank for their players to roll. */
async function heroesLeftToRoll(plan: StartPlan): Promise<ReadonlySet<string>> {
  if (plan.heroes !== "players") return new Set();
  await until(() => heroesWhoRoll.value !== undefined, PRESENCE_TIMEOUT_MS);
  if (heroesWhoRoll.value !== undefined) return heroesWhoRoll.value;
  toast.info("Couldn't tell who is online, so you roll for every hero.");
  return new Set();
}

async function start(plan: StartPlan) {
  if (starting.value || store.rollingInitiative) return;
  starting.value = true;
  error.value = null;
  lastPlan = plan;
  // The DM left, another device began the fight, or another one took over the store.
  const calledOff = () => gone || store.started || store.encounterId !== encounterId;
  try {
    if (!(await until(() => ready, READ_TIMEOUT_MS))) throw new Error("Your party could not be read. Check your connection.");
    if (calledOff()) return;
    const sessionId = await joinSession(plan);
    if (calledOff()) return;
    const leaveFor = await heroesLeftToRoll(plan);
    if (calledOff()) return;
    const surprised = plan.surprised ?? [];
    // What is already rolled is kept, so a retry asks for nothing twice.
    await store.rollBlanks(leaveFor, new Set(toSurprise(store.combatants, store.factions, surprised)));
    if (calledOff()) return;
    await send({ type: "start", sessionId, surprised });
  } catch (cause) {
    error.value = failureLine("Couldn't start the fight.", cause);
  } finally {
    starting.value = false;
  }
}

function onConfirm(choice: StartPlan) {
  // The sheet stays clickable while it animates out.
  if (starting.value) return;
  void start(planFromChoice(choice));
}

function retry() {
  if (lastPlan) void start(lastPlan);
}

function leave() {
  void router.push(`/encounters/${encounterId}`);
}

// "Start fight" pressed elsewhere. The query goes at once, so neither a reload nor a slow dice prompt leaves it behind.
watch(
  () => route.query.start,
  (intent) => {
    if (intent === undefined) return;
    const plan = readStartQuery(route.query);
    const rest = { ...route.query };
    delete rest.start;
    delete rest.test;
    delete rest.surprised;
    void router.replace({ query: rest });
    if (plan) void start(plan);
  },
  { immediate: true },
);
</script>
