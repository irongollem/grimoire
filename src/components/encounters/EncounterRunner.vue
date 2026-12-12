<template>
  <div class="runner-root">
    <RunnerUnsavedNotice :unsent="store.unsentBatches" :failures="store.sendFailures" />
    <RunnerPhoneHeader
      v-if="isMobile"
      :encounter-id="encounterId"
      :is-live="isLive"
      :going-live="goingLive"
      :can-go-live="!!campaign.activeCampaignId"
      :can-open-battle-map="canOpenBattleMap"
      :turn-timer-seconds="turnTimerSeconds"
      :turn-reset-key="turnResetKey"
      :can-generate="campaign.isAiEnabled"
      @tools="toolsOpen = true"
      @go-live="handleGoLive"
      @table-screen="openTableScreen"
      @generate="openGenerator"
      @abandon="handleAbandon"
      @end-combat="handleEndCombat"
    />

    <!-- Tablet and up, with a battle map: one Play screen, initiative + map + sheet (#1125). -->
    <PlayLayout
      v-else-if="canOpenBattleMap"
      class="flex-1"
      v-model:selected-id="selectedId"
      v-model:selected-trap-id="selectedTrapId"
      v-model:tools-open="toolsOpen"
      :encounter-id="encounterId"
      :is-live="isLive"
      :going-live="goingLive"
      :can-go-live="!!campaign.activeCampaignId"
      :can-generate="campaign.isAiEnabled"
      :turn-timer-seconds="turnTimerSeconds"
      :turn-reset-key="turnResetKey"
      :party-members="partyMembers ?? []"
      @start="startFight"
      @go-live="handleGoLive"
      @table-screen="openTableScreen"
      @generate="openGenerator"
      @abandon="handleAbandon"
      @end-fight="handleEndCombat"
    />

    <!-- No battle map: the classic runner, a top bar over the list and a sheet. -->
    <div v-else class="runner-topbar">
      <RouterLink :to="`/encounters/${encounterId}`" class="back-link">
        ← Back to Builder
      </RouterLink>

      <div class="round-controls">
        <AppButton
          variant="outline"
          size="sm"
          :icon="IconChevronLeft"
          aria-label="Previous turn"
          :disabled="store.round === 0 || store.busy"
          @click="store.prevTurn()"
        />
        <span class="round-label">{{ store.round === 0 ? 'Pre-Combat' : 'Round ' + store.round }}</span>
        <TurnTimer
          v-if="turnTimerSeconds !== null && store.round > 0"
          :seconds="turnTimerSeconds"
          :reset-key="turnResetKey"
        />
        <AppButton
          variant="primary"
          size="sm"
          label="Next Turn"
          :icon-right="IconChevronRight"
          :disabled="store.round === 0"
          :loading="store.busy"
          @click="store.nextTurn()"
        />
        <AppCheckbox
          v-model="autopilot"
          label="Autopilot"
          title="Play every creature's turn for me and pass it on. Stops at a player's turn."
          data-testid="runner-autopilot"
        />
      </div>

      <div class="top-right">
        <span class="encounter-name">{{ store.encounterName }}</span>
        <ManualHelpLink page="encounter-runner" />
        <StartFightButton
          v-if="store.round === 0"
          :encounter-id="encounterId"
          :encounter-name="store.encounterName"
          size="sm"
          :already-live="isLive"
          @start="startFight"
        />
        <!-- While live this button stops it, so its name says so: "● Live"
             alone named the state and hid the action. `go-live-btn` and
             `live-active` carry no style: scripts/promo waits on them. -->
        <AppButton
          v-if="campaign.activeCampaignId"
          class="go-live-btn"
          :class="{ 'live-active': isLive }"
          :variant="isLive ? 'tinted' : 'outline'"
          tone="success"
          size="sm"
          :icon="IconLive"
          :label="goingLive ? 'Starting…' : isLive ? '● Live' : 'Go Live'"
          :aria-label="isLive ? 'Live. Stop sharing with players' : undefined"
          :tooltip="isLive ? 'Live. Click to stop sharing with players' : appUi.sessionRunning ? 'Go Live' : 'Go Live (also starts the session)'"
          :disabled="goingLive"
          @click="handleGoLive"
        />
        <!-- Why there is no map to fight on: the Play screen needs a calibrated battle map. -->
        <AppButton
          variant="outline"
          size="sm"
          :icon="IconMap"
          label="Battle Map"
          :tooltip="battleMapDisabledReason"
          disabled
        />
        <RunnerGenerateMenu v-if="campaign.isAiEnabled" @generate="openGenerator" />
        <AppButton
          variant="outline"
          size="sm"
          :icon="IconDungeon"
          label="Abandon"
          tooltip="Abandon: end run without syncing HP or discovering monsters"
          @click="handleAbandon"
        />
        <AppButton
          variant="tinted"
          tone="danger"
          emphasis="outline"
          size="sm"
          :icon="IconFlag"
          label="End Combat"
          @click="handleEndCombat"
        />
      </div>
    </div>

    <!-- Rolls the turn hooks left to the DM, and conditions that just ended -->
    <RunnerDueConditions v-if="isMobile || !canOpenBattleMap" />
    <!-- Events that came up and wait for the DM to apply or skip them -->
    <RunnerPendingEvents v-if="isMobile || !canOpenBattleMap" />

    <!-- Phone: one column, the list owns the screen. Surprise, events, traps,
         spawn and the DM note live in the tools sheet; the stat block is a
         full-screen layer; the turn bar sits above the bottom nav. -->
    <template v-if="isMobile">
      <div v-if="canOpenBattleMap" class="shrink-0 border-b border-border bg-card px-3 py-1.5">
        <SegmentedControl v-model="phoneTab" :options="PHONE_TABS" variant="outline" size="sm" block />
      </div>
      <PlayPhoneMap v-if="canOpenBattleMap && phoneTab === 'map'" :encounter-id="encounterId" />
      <div v-else class="min-h-0 flex-1 overflow-y-auto">
        <div class="px-3 pt-2 empty:hidden"><RunnerBossMechanics /></div>
        <RunnerCombatantList :selected-id="selectedId" @select="selectedId = $event" />
      </div>
      <RunnerTurnBar
        :encounter-id="encounterId"
        :is-live="isLive"
        @start="startFight"
        @prev="store.prevTurn()"
        @next="store.nextTurn()"
        @open-active="openActiveCombatant"
      />
      <RunnerToolsSheet
        v-model:open="toolsOpen"
        :encounter-id="encounterId"
        v-model:selected-trap-id="selectedTrapId"
        @update:selected-trap-id="(id) => { if (id) selectedId = null; }"
      />
      <Teleport to="body">
        <div
          v-if="selectedId !== null || selectedTrapId !== null"
          class="fixed inset-0 z-50 flex flex-col bg-card pt-safe pb-safe"
        >
          <RunnerEntityDetail
            class="min-h-0 flex-1"
            :selected-id="selectedId"
            :selected-trap-id="selectedTrapId"
            :monsters="store.availableMonsters"
            :party-members="partyMembers ?? []"
            @close="selectedId = null; selectedTrapId = null"
          />
        </div>
      </Teleport>
    </template>

    <!-- Body: list + optional detail panel -->
    <div v-else-if="!canOpenBattleMap" class="runner-body-wrap">
      <!-- Initiative list -->
      <div class="runner-body">
        <!-- Surprise strip, then lair + legendary actions -->
        <RunnerSurprisePanel />
        <RunnerBossMechanics />
        <!-- Events, hazards in play and traps: a strip, and only when the fight has any -->
        <div class="px-3 py-1.5 empty:hidden">
          <RunnerDmTools
            v-model:selected-trap-id="selectedTrapId"
            @update:selected-trap-id="(id) => { if (id) selectedId = null; }"
          />
        </div>
        <RunnerCombatantList
          :selected-id="selectedId"
          @select="selectedId = $event"
        />
        <!-- Spawn panel at the bottom of the main list -->
        <RunnerSpawnPanel />
        <!-- The DM's note on this encounter, at the foot of the list so it scrolls
             with the run rather than competing with the stat block panel. -->
        <div class="p-3">
          <DmNoteBox type="encounter" :id="encounterId" :label="store.encounterName" />
        </div>
      </div>

      <!-- Stat block detail panel with draggable left border -->
      <template v-if="selectedId !== null || selectedTrapId !== null">
        <ResizeHandle @mousedown="startMouse" @touchstart="startTouch" />
        <div class="panel-shell" :style="{ width: detailWidth + 'px' }">
          <RunnerEntityDetail
            :selected-id="selectedId"
            :selected-trap-id="selectedTrapId"
            :monsters="store.availableMonsters"
            :party-members="partyMembers ?? []"
            @close="selectedId = null; selectedTrapId = null"
          />
        </div>
      </template>
    </div>

    <ComplicationGeneratorDialog v-if="campaign.isAiEnabled" v-model="generatorOpen" :mode="generatorMode" :steer-seed="generatorSeed" />
  </div>
</template>

<script setup lang="ts">
import { useConfirm } from "@/composables/useConfirm";
import { useEncounterSite } from "@/composables/locations/useEncounterSite";
import { afterFightRoute } from "@/lib/locations/explore";
import { takesPartInCombat } from "@/lib/encounters/companionCombat";
import { wholePartyAudience } from "@/lib/reveal";
const { confirm } = useConfirm();
import { ref, computed, watch, onUnmounted, provide } from "vue";
import { useRouter, useRoute } from "vue-router";
import { IconChevronLeft, IconChevronRight, IconDungeon, IconFlag, IconLive, IconMap } from '@/lib/icons';
import AppButton from '@/components/common/controls/AppButton.vue';
import ManualHelpLink from '@/components/common/ManualHelpLink.vue';
import { useEncounter } from "@/composables/encounters/useEncounters";
import { useCombatExploration } from "@/composables/encounters/useCombatExploration";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useCompanions } from "@/composables/encounters/useCompanions";
import { useUpdateNpc } from "@/composables/npcs/useNpcs";
import { buildNpcSyncUpdate } from "@/lib/encounters/npcEncounterSync";
import { useEncounterLive } from "@/composables/encounters/useEncounterLive";
import { useFightCommands } from "@/composables/encounters/useFightCommands";
import { RUNNER_STAND_INS, RUNNER_TAKE_TURN, autopilotDownTakesTurn, autopilotStopsAt, createRunnerTakeTurn, standInIdsOf } from "@/components/encounters/runnerResolve";
import { useCreatureTurns } from "@/composables/encounters/useCreatureTurns";
import { useRunnerAutopilot } from "@/composables/encounters/useRunnerAutopilot";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import { ensureCampaignSession } from "@/composables/campaign/useCampaignSession";
import { useToast } from "@/composables/useToast";
import { useCampaignStore } from "@/stores/campaign";
import { useAppUiStore } from "@/stores/ui/app";
import { useAutoDiscoverMonsters } from "@/composables/encounters/useDiscoveredMonsters";
import { usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import { initiativePromptArgs } from "@/composables/encounters/initiativePrompt";
import { useCombatantExtras } from "@/composables/encounters/useCombatantExtras";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import { useOptionalRules, isRuleEffectivelyEnabled } from "@/composables/rules/useOptionalRules";
import { tableRulesOf } from "@/systems/dnd5e/optionalRules/tableRules";
import { useTurnTimerConfig } from "@/composables/encounters/useTurnTimerConfig";
import { requestAudioTheme, releaseAudioTheme } from "@/lib/audio/audioTriggers";
import { useEvergreenWildShape } from "@/composables/encounters/useEvergreenWildShape";
import RunnerCombatantList from "./RunnerCombatantList.vue";
import RunnerUnsavedNotice from "./RunnerUnsavedNotice.vue";
import RunnerDueConditions from "./RunnerDueConditions.vue";
import RunnerPendingEvents from "./RunnerPendingEvents.vue";
import RunnerEntityDetail from "./RunnerEntityDetail.vue";
import RunnerDmTools from "./RunnerDmTools.vue";
import RunnerGenerateMenu from "./RunnerGenerateMenu.vue";
import ComplicationGeneratorDialog from "./ComplicationGeneratorDialog.vue";
import { useAskPrefill } from "@/ai/ask/screens/useAskPrefill";
import type { ComplicationMode } from "@/ai/useComplicationGeneration";
import RunnerBossMechanics from "./RunnerBossMechanics.vue";
import RunnerSurprisePanel from "./RunnerSurprisePanel.vue";
import RunnerPhoneHeader from "./RunnerPhoneHeader.vue";
import PlayLayout from "./play/PlayLayout.vue";
import PlayPhoneMap from "./play/PlayPhoneMap.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import ResizeHandle from "@/components/common/layout/ResizeHandle.vue";
import { useDetailResize } from "@/composables/encounters/useDetailResize";
import RunnerTurnBar from "./RunnerTurnBar.vue";
import RunnerToolsSheet from "./RunnerToolsSheet.vue";
import { useIsMobile } from "@/composables/useBreakpoint";
import DmNoteBox from "@/components/notes/DmNoteBox.vue";
import RunnerSpawnPanel from "./RunnerSpawnPanel.vue";
import TurnTimer from "./TurnTimer.vue";
import StartFightButton from "./StartFightButton.vue";
import { readStartQuery, toSurprise, type StartPlan } from "@/lib/encounters/startFight";
import { useHeroesWhoRoll } from "@/composables/encounters/useHeroesWhoRoll";

const store = useEncounterRunStore();
const router = useRouter();
const route = useRoute();
// The fight this runner was mounted for. The surface unmounts the runner when the route's id changes, and by then
// `route.params.id` already names the next fight, so anything sent while leaving must not read it.
const mountedFor = route.params.id as string;
const encounterId = computed(() => mountedFor);
const fightSite = useEncounterSite(encounterId);
const campaign = useCampaignStore();
const appUi = useAppUiStore();
const toast = useToast();
const { isLive, liveState, liveStateLoaded } = useEncounterLive(encounterId.value);
// The loaded flag and the row are shared by every screen, so right after switching fights they can still describe
// the last one. Going live on a lobby that already is live wipes the players' rolls, so it waits for this.
const liveRowRead = computed(
  () => liveStateLoaded.value && (liveState.value === null || liveState.value.encounter_id === mountedFor),
);
const goingLive = ref(false);

// Every change to the fight goes to the server as a command (`store.dispatch`, queued behind what the screen
// shows at once); this keeps them moving and brings the server's answers back. It also sends the lifecycle
// commands below: going live, going private, ending and abandoning. A fight the server will not take
// commands for any more (ended on another device, gone) leaves the runner.
const fight = useFightCommands(encounterId, {
  onLost: () => {
    releaseEncounterAudio();
    void router.push(`/encounters/${encounterId.value}`).then(() => fight.releaseFight());
  },
});

// Every panel that lists a creature's actions offers "Run this turn for me" through this (Runner, Play, phone).
const runnerTakeTurn = createRunnerTakeTurn(fight.takeTurn, (error) => toast.fromError(error, "Couldn't run that turn."));
provide(RUNNER_TAKE_TURN, runnerTakeTurn);

// Autopilot (#1203, carried into #1021 row 5a): a standing switch that has the server play every creature's turn
// and pass it on, the way the solo table does, so the Dungeon Master only steps in for the players. It stops at a
// player's turn (not a stand-in's, which the AI plays), at anyone the rules cannot play, when a turn could not be run (the reason is on that creature's
// panel), and when a creature walked out of a player's reach: that opportunity attack is the table's to settle
// before the turn moves on. Kept on this device.
const autopilot = useRunnerAutopilot();
// The characters whose player let the AI play them and whose DM switched it on (#1021 row 26): autopilot plays their turns, down or up.
const { data: partyMembers } = useActiveParty();
const standIns = computed(() => standInIdsOf(partyMembers.value ?? []));
provide(RUNNER_STAND_INS, standIns);
useCreatureTurns({
  enabled: () => autopilot.value,
  stopsAt: (now) => autopilotStopsAt(standIns.value)(now),
  downTakesTurn: (now) => autopilotDownTakesTurn(standIns.value)(now),
  started: () => store.started,
  active: () => store.activeCombatant,
  turnKey: () => `${store.round}:${store.activeCombatant?.instance_id}`,
  run: async (instanceId) => {
    await runnerTakeTurn.run(instanceId);
    if (runnerTakeTurn.errors[instanceId] !== undefined) return false;
    const result = runnerTakeTurn.results[instanceId];
    return result === undefined || result.provokedPlayer.length === 0;
  },
  next: () => store.nextTurn(),
});

// The runner resolves combatants' stored monster_id (detail panel, auto-discover
// on go-live) rather than letting the DM pick, so scoping must stay off here.
const { data: companions } = useCompanions();
const { data: encounter } = useEncounter(encounterId);
// Shared with the Play map (via useEncounterRoom internally): the two must never disagree
// about which map an encounter opens on, which cells are its focus room, or when it is legal.
const { canOpenBattleMap, battleMapDisabledReason, mapPlaceId } = useCombatExploration(encounterId);

/** The table screen is the map's own, a second window for the TV; it follows this fight while it is live (#1133). */
function openTableScreen() {
  if (mapPlaceId.value === null) return;
  window.open(`/locations/${mapPlaceId.value}/table`, "_blank", "noopener,noreferrer");
}
const { mutateAsync: updateNpc } = useUpdateNpc();
const { mutateAsync: autoDiscover } = useAutoDiscoverMonsters();

const selectedId = ref<string | null>(null);
const selectedTrapId = ref<string | null>(null);

// Phone shell (below md): its own header, turn bar and tools sheet.
const isMobile = useIsMobile();
const toolsOpen = ref(false);
// Phone with a battle map: the list, or the same map as the Play screen.
type PhoneTab = "list" | "map";
const phoneTab = ref<PhoneTab>("list");
const PHONE_TABS: { value: PhoneTab; label: string }[] = [
  { value: "list", label: "List" },
  { value: "map", label: "Map" },
];

/** The turn bar's centre: open the active combatant's stat block and actions. */
function openActiveCombatant() {
  const active = store.activeCombatant;
  if (!active) return;
  selectedTrapId.value = null;
  selectedId.value = active.instance_id;
}

// The AI complication / reinforcement generator, opened from the top bar's menu
// or the phone's overflow menu. Hidden, not disabled, when the campaign's AI is off.
const generatorOpen = ref(false);
const generatorMode = ref<ComplicationMode>("complication");

function openGenerator(mode: ComplicationMode) {
  generatorMode.value = mode;
  generatorOpen.value = true;
}

// Ask Grimoire (#1253) opens the complication dialog with the DM's wording as the steer; the DM presses Generate.
const generatorSeed = ref<{ text: string } | null>(null);
useAskPrefill("complication", (text, inputs) => {
  generatorSeed.value = { text };
  openGenerator(inputs.mode === "reinforcements" ? "reinforcements" : "complication");
});

const { detailWidth, startMouse, startTouch } = useDetailResize(320);

// ── Initiative rolling ───────────────────────────────────────────────────────
// The store owns the "who still needs a value" logic; the actual d20 goes
// through promptRoll so the DM's physical-dice preference is honoured — one
// manual-entry prompt per combatant, in initiative-list order. Rolls are silent:
// the initiative order is broadcast through the live encounter state anyway, and
// posting each monster's roll to campaign chat would leak the hidden ones.
// `store.rollingInitiative` is the shared busy flag — the top bar and every
// per-combatant roll button disable together, since the manual-entry prompt is a
// single global slot.
const { promptRoll } = usePromptedRoll();

// The table's edition decides which condition rules (Exhaustion, check
// disadvantage) an initiative roll follows; the store's re-roll reads it too.
const { ruleset } = useTableRuleset();
watch(ruleset, (r) => store.setRuleset(r), { immediate: true });

const { extrasFor } = useCombatantExtras(() => partyMembers.value);
store.setInitiativeRoller(async (combatant) => {
  const result = await promptRoll({
    counts: { 20: 1 },
    ...initiativePromptArgs(combatant, ruleset.value, await extrasFor(combatant)),
    label: `Initiative · ${combatant.name}`,
    senderName: combatant.name,
    silent: true,
  });
  return result?.total ?? null;
});

// ── Optional combat rules (turn timer + random initiative) ───────────────────
const { data: campaignRules } = useOptionalRules();

// Re-roll initiative each round when the DM has enabled the rule. Kept in sync
// so toggling it mid-fight takes effect on the next round wrap.
watch(
  () => isRuleEffectivelyEnabled(campaignRules.value, "random_initiative"),
  (on) => store.setRandomizeInitiativeEachRound(on),
  { immediate: true },
);

// The rules a fight reads (massive damage, morale, lingering injuries) are laid under it like the flag above.
watch(
  () => tableRulesOf(campaignRules.value ?? []),
  (rules) => store.setTableRules(rules),
  { immediate: true, deep: true },
);

// Turn timer — restarts whenever the active combatant or round changes.
const { turnTimerSeconds, turnResetKey } = useTurnTimerConfig(
  computed(() => store.round),
  computed(() => store.activeCombatant?.instance_id),
);

// ── Themed audio ─────────────────────────────────────────────────────────────
//
// Fired on Start fight rather than Go Live: Go Live is about the player
// portal, and most tables running this are in one room. The music should come
// up when the fight starts, whether or not anyone is watching remotely.
//
// This asks; it does not command. If nothing is tagged with the encounter's
// theme the soundboard leaves the room exactly as it found it.
const audioSourceId = computed(() => `encounter:${encounterId.value}`);

function requestEncounterAudio() {
  const current = encounter.value;
  if (!current) return;
  const theme = current.audio_theme;
  if (theme === null || theme.trim() === "") return;
  requestAudioTheme({
    sourceId: audioSourceId.value,
    theme,
    slot: "music",
    label: current.name,
    kind: "encounter",
  });
}

function releaseEncounterAudio() {
  releaseAudioTheme(audioSourceId.value);
}

let starting = false;

const heroesWhoRoll = useHeroesWhoRoll();

/** Start fight: mark who is surprised, share it if the plan says so, then roll what the DM rolls and begin round 1.
 *  A fight already begun is only shared. */
async function startFight(plan: StartPlan) {
  if (starting || goingLive.value || store.rollingInitiative || (store.started && !plan.share)) return;
  if (!store.started && plan.heroes === "players" && heroesWhoRoll.value === undefined) {
    toast.error("Still checking who is at the table. Try again in a moment.");
    return;
  }
  starting = true;
  try {
    if (plan.share && !liveRowRead.value) {
      toast.error("Still checking whether this fight is live. Try again in a moment.");
      return;
    }
    // The lobby's own command, and before both going live and the rolls: going live sends what is queued first, so
    // no player sees the fight without the mark their initiative roll needs.
    if (!store.started) {
      for (const id of toSurprise(store.combatants, store.factions, plan.surprised ?? [])) store.toggleSurprised(id);
    }
    if (plan.share) {
      // Never twice: go_live on a live lobby blanks the rolls on the players' sheets.
      if (!isLive.value && !(await goLive())) return;
      // The wait may have outlasted this fight in the store.
      if (store.encounterId !== mountedFor) return;
    }
    if (store.started) return;
    await store.startCombat({ leaveFor: plan.heroes === "players" ? heroesWhoRoll.value : undefined });
    if (store.encounterId === mountedFor) requestEncounterAudio();
  } finally {
    starting = false;
  }
}

async function handleGoLive() {
  if (!isLive.value) {
    await goLive();
    return;
  }
  // Stops showing the fight to the players; the fight itself goes on.
  try {
    await fight.lifecycle({ type: "go_private" });
  } catch (error) {
    toast.error(toast.fromError(error, "Couldn't stop sharing with players."));
  }
}

/** Shares the fight with the players. False when it did not go live; the DM has been told why. */
async function goLive(): Promise<boolean> {
  const campaignId = campaign.activeCampaignId;
  if (!campaignId) return false;
  goingLive.value = true;
  try {
    try {
      // Combat runs *inside* a session, so going live starts one if the DM has not (unnumbered; the DM can
      // number it from the log). `session_id` is that `campaign_sessions` row, which is what makes "what did we
      // play on Thursday" answerable from one column. See #758. The server stops the campaign's other live
      // fight and, in the lobby, blanks last session's rolls on the sheets; what the fight itself holds stays.
      const session = await ensureCampaignSession(campaignId);
      await fight.lifecycle({ type: "go_live", sessionId: session.id });
      // Going live starts the session when there isn't one, because a DM hitting
      // Run is at the table. Said out loud rather than done quietly: the session
      // is what makes NPC reveals announce themselves to players, and that is not
      // a thing to switch on behind someone's back. See #758.
      if (session.started) toast.info("Session started. Reveals now announce to your players.");
    } catch (error) {
      toast.error(toast.fromError(error, "Couldn't go live."));
      return false;
    }

    // Auto-discover only revealed monsters when going live — hidden/unseen
    // combatants haven't been seen by players yet.
    const monsterIds = new Set(
      store.combatants
        .filter((c) => c.type === "monster" && c.monster_id && c.reveal_state === "revealed")
        .map((c) => c.monster_id!),
    );
    if (monsterIds.size > 0) {
      const monstersToDiscover = store.availableMonsters.filter((m) => monsterIds.has(m.id));
      try {
        await autoDiscover({ monsters: monstersToDiscover, audience: wholePartyAudience() });
      } catch (error) {
        toast.error(toast.fromError(error, "The fight is live, but its monsters weren't added to the players' bestiary."));
      }
    }
    return true;
  } finally {
    goingLive.value = false;
  }
}

// The party's sheets reach the fight through the server (`sync_party`, see useFightCommands), and the
// character-row writes a fight makes are the server's too, so nothing here reads or writes a party row.
useEvergreenWildShape();

// ── Live roster-NPC sync ─────────────────────────────────────────────────────
// Roster NPCs run as combatants of type "monster" carrying an `npc_id`. Their
// records are written back the moment it matters — NOT at conclusion: a token the
// DM cycles to "revealed" (seen) joins the party's seen list, and a token that
// drops to 0 HP is marked dead — but a hidden death is recorded without being
// disclosed (reveal always requires being seen). Mirrors how monster discovery
// fires on reveal. Dedup is by the builder itself: it returns null when nothing
// would change, and we patch the local snapshot so re-fires stay no-ops.
watch(
  () => store.combatants
    .filter((c) => c.type === "monster" && c.npc_id)
    .map((c) => ({ npcId: c.npc_id!, seen: c.reveal_state === "revealed", died: c.hp <= 0 })),
  (rows) => {
    const partyMemberIds = (partyMembers.value ?? []).map((m) => m.id);
    for (const row of rows) {
      if (!row.seen && !row.died) continue;
      const npc = store.availableNpcs.find((n) => n.id === row.npcId);
      if (!npc) continue;
      const update = buildNpcSyncUpdate(npc, partyMemberIds, { seen: row.seen, died: row.died });
      if (update) {
        Object.assign(npc, update); // keep the local snapshot fresh so re-fires stay no-ops
        void updateNpc({ id: row.npcId, update });
      }
    }
  },
);

// ── Companion bench sync (lobby only) ────────────────────────────────────────
// A companion's `combat_ready` flag can flip while the lobby (round 0) is open
// — the DM benches one from CompanionCard, or the owning player toggles theirs.
// The `companions` query is kept fresh by useCampaignLiveSync (mounted in the
// layout, "companions" is in its SYNC_TABLES list), so this watch reconciles
// the roster against it: benched → drop the combatant, un-benched → add it
// back. Runs `immediate` so a stale `combatants_live` row (bench toggled while
// no one had the runner open) is reconciled the moment it mounts. Once combat
// starts (round > 0) the roster is locked — companions already in the fight
// stay in it regardless of a bench toggle.
watch(
  companions,
  (comps) => {
    if (!comps || store.round !== 0) return;
    const enc = encounter.value;
    if (!enc) return;
    for (const compId of enc.companion_ids ?? []) {
      const comp = comps.find((c) => c.id === compId);
      if (!comp || !takesPartInCombat(comp)) continue;
      const instanceId = `c-${comp.id}`;
      const exists = store.combatants.some((c) => c.instance_id === instanceId);
      if (comp.combat_ready === false) {
        if (exists) store.removeCombatant(instanceId);
      } else if (!exists) {
        store.addCompanionCombatant(comp, enc.party_member_factions?.[comp.id] ?? "players");
      }
    }
  },
  { deep: true, immediate: true },
);

onUnmounted(() => {
  store.setInitiativeRoller(null);
  // Leaving the runner mid-fight still gives the slot back. Without this the
  // battle music would follow the DM around the app with nothing left on screen
  // to stop it.
  releaseEncounterAudio();
});

// Start fight pressed elsewhere arrives as ?start= (#1437): run it once the live row, the party (the DM's roll for
// a hero reads their sheet) and who is at the table are read. The query goes first, so neither a reload nor a slow dice prompt leaves
// it behind. Declared after what it uses, since an immediate watch runs at once.
let startIntentHandled = false;
watch(
  [() => route.query.start, liveRowRead, () => heroesWhoRoll.value !== undefined],
  async ([intent, liveRead, tableRead]) => {
    if (intent === undefined || !liveRead || !tableRead || startIntentHandled) return;
    startIntentHandled = true;
    const plan = readStartQuery(route.query);
    const rest = { ...route.query };
    delete rest.start;
    delete rest.share;
    delete rest.surprised;
    await router.replace({ query: rest });
    if (plan && store.encounterId === mountedFor) await startFight(plan);
  },
  { immediate: true },
);

async function handleAbandon() {
  if (!await confirm("Abandon this run? Party HP and conditions will NOT be updated.")) return;
  try {
    // Hit points and conditions stay as they were; the server clears the rolls, which belonged to this fight.
    await fight.lifecycle({ type: "abandon" });
  } catch (error) {
    toast.error(toast.fromError(error, "Couldn't abandon the fight."));
    return;
  }
  releaseEncounterAudio();
  fight.releaseFight();
  router.push(`/encounters/${encounterId.value}`);
}

async function handleEndCombat() {
  if (!await confirm("End combat? Party HP, conditions, and curses will be updated.")) return;
  try {
    // The server writes what the fight leaves on each character, companion and the party's standing, from the
    // sheets as the players last changed them and the tokens as they stand (#1133 decision 7).
    await fight.lifecycle({ type: "end_combat", siteId: fightSite.value?.id ?? null });
  } catch (error) {
    toast.error(toast.fromError(error, "Couldn't end the fight."));
    return;
  }
  // Hands the music slot back to whatever was playing before the fight, or
  // stops it if the DM had nothing running.
  releaseEncounterAudio();
  fight.releaseFight();
  // A fight anchored in a site goes back to exploring it; any other back to its encounter (#1125).
  router.push(afterFightRoute(encounterId.value, fightSite.value));
}
</script>

<style scoped>
@reference "@/assets/main.css";

.runner-root {
  @apply flex flex-col h-full min-h-0;
}

.runner-topbar {
  @apply flex items-center gap-4 px-4 py-3 border-b border-border bg-card shrink-0 flex-wrap;
}

.back-link {
  @apply text-label-lg text-muted-foreground hover:text-foreground transition-colors;
}

.round-controls {
  @apply flex items-center gap-1 ml-auto;
}

.round-label {
  @apply text-heading-sm font-bold text-foreground px-2;
}

.top-right {
  @apply flex items-center gap-2;
}

.encounter-name {
  @apply text-heading-sm font-bold text-foreground hidden sm:block;
}

.runner-body-wrap {
  @apply flex flex-1 min-h-0 overflow-hidden;
}

/* The combatant rows lay themselves out by the list's own width, which the
   stat block panel beside it takes from (RunnerCombatantRow). */
.runner-body {
  @apply flex-1 overflow-y-auto min-w-0;
  container: runner-list / inline-size;
}

.panel-shell {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  min-height: 0;
}
</style>
