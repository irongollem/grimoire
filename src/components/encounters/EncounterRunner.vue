<template>
  <div class="runner-root">
    <RunnerUnsavedNotice :unsent="store.unsentBatches" :failures="store.sendFailures" />
    <!-- Before round 1 there is nothing to run: the runner only asks how to start (#1437). -->
    <RunnerNotStarted
      v-if="!store.started && store.encounterId === mountedFor"
      :encounter-id="encounterId"
      :encounter-name="store.encounterName"
      :ready="readyToStart"
      :send="sendStart"
    />

    <!-- A fight that is over has left the store: nothing is drawn while the page leaves. -->
    <template v-else-if="store.started">
    <RunnerPhoneHeader
      v-if="isMobile"
      :encounter-id="encounterId"
      :heroes="heroes"
      :test-run="testRun"
      :can-open-battle-map="canOpenBattleMap"
      :turn-timer-seconds="turnTimerSeconds"
      :turn-reset-key="turnResetKey"
      :can-generate="campaign.isAiEnabled"
      @tools="toolsOpen = true"
      @table-screen="openTableScreen"
      @generate="openGenerator"
      @abandon="handleAbandon"
      @end-combat="handleEndCombat"
      @reroll-initiative="handleRerollInitiative"
    />

    <!-- Tablet and up, with a battle map: one Play screen, initiative + map + sheet (#1125). -->
    <PlayLayout
      v-else-if="canOpenBattleMap"
      class="flex-1"
      v-model:selected-id="selectedId"
      v-model:selected-trap-id="selectedTrapId"
      v-model:tools-open="toolsOpen"
      :pinned="pinned"
      :encounter-id="encounterId"
      :heroes="heroes"
      :test-run="testRun"
      :can-generate="campaign.isAiEnabled"
      :turn-timer-seconds="turnTimerSeconds"
      :turn-reset-key="turnResetKey"
      :party-members="partyMembers ?? []"
      @toggle-pin="togglePin"
      @table-screen="openTableScreen"
      @generate="openGenerator"
      @abandon="handleAbandon"
      @end-fight="handleEndCombat"
      @reroll-initiative="handleRerollInitiative"
    />

    <!-- No battle map: the classic runner, a top bar over the list and a sheet. -->
    <RunnerTopBar
      v-else
      v-model:autopilot="autopilot"
      :encounter-id="encounterId"
      :heroes="heroes"
      :test-run="testRun"
      :can-generate="campaign.isAiEnabled"
      :turn-timer-seconds="turnTimerSeconds"
      :turn-reset-key="turnResetKey"
      :battle-map-reason="battleMapDisabledReason"
      @generate="openGenerator"
      @abandon="handleAbandon"
      @end-fight="handleEndCombat"
      @reroll-initiative="handleRerollInitiative"
    />

    <!-- Rolls the turn hooks left to the DM, and conditions that just ended -->
    <RunnerDueConditions v-if="isMobile || !canOpenBattleMap" />
    <!-- Events that came up and wait for the DM to apply or skip them -->
    <RunnerPendingEvents v-if="isMobile || !canOpenBattleMap" />

    <!-- Phone: one column, the list owns the screen. Events, traps,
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
        @prev="store.prevTurn()"
        @next="store.nextTurn()"
        @open-active="openActiveCombatant"
      />
      <RunnerToolsSheet
        v-model:open="toolsOpen"
        :encounter-id="encounterId"
        v-model:selected-trap-id="selectedTrapId"
        @update:selected-trap-id="(id) => { if (id) dropPassingPick(); }"
      />
      <Teleport to="body">
        <div
          v-if="selectedId !== null || selectedTrapId !== null"
          class="fixed inset-0 z-50 flex flex-col bg-card pt-safe pb-safe"
        >
          <RunnerEntityDetail
            class="min-h-0 flex-1"
            :selected-id="selectedTrapId === null ? selectedId : null"
            :selected-trap-id="selectedTrapId"
            :monsters="store.availableMonsters"
            :party-members="partyMembers ?? []"
            @close="closeDetail"
          />
        </div>
      </Teleport>
    </template>

    <!-- Body: list + optional detail panel -->
    <div v-else-if="!canOpenBattleMap" class="runner-body-wrap">
      <!-- Initiative list -->
      <div class="runner-body">
        <!-- Lair and legendary actions -->
        <RunnerBossMechanics />
        <!-- Events, hazards in play and traps: a strip, and only when the fight has any -->
        <div class="px-3 py-1.5 empty:hidden">
          <RunnerDmTools
            v-model:selected-trap-id="selectedTrapId"
            @update:selected-trap-id="(id) => { if (id) dropPassingPick(); }"
          />
        </div>
        <!-- The list holds the DM's pick alone, so a row's quick-HP strip opens on a click and never on a turn change. -->
        <RunnerCombatantList :selected-id="selectedId" @select="selectFromList" />
        <!-- Spawn panel at the bottom of the main list -->
        <RunnerSpawnPanel />
        <!-- The DM's note on this encounter, at the foot of the list so it scrolls
             with the run rather than competing with the stat block panel. -->
        <div class="p-3">
          <DmNoteBox type="encounter" :id="encounterId" :label="store.encounterName" />
        </div>
      </div>

      <!-- Stat block detail panel with draggable left border. It follows the turn unless the DM picks or pins. -->
      <template v-if="shownId !== null || selectedTrapId !== null">
        <ResizeHandle @mousedown="startMouse" @touchstart="startTouch" />
        <div class="panel-shell" :style="{ width: detailWidth + 'px' }">
          <RunnerEntityDetail
            :selected-id="selectedTrapId === null ? shownId : null"
            :selected-trap-id="selectedTrapId"
            :monsters="store.availableMonsters"
            :party-members="partyMembers ?? []"
            :status="status"
            :return-to="returnTo"
            :closable="status !== 'follows'"
            @toggle-pin="togglePin"
            @back-to-turn="showTurn"
            @close="closeDetail"
          />
        </div>
      </template>
    </div>
    </template>

    <ComplicationGeneratorDialog v-if="campaign.isAiEnabled" v-model="generatorOpen" :mode="generatorMode" :steer-seed="generatorSeed" />
  </div>
</template>

<script setup lang="ts">
import { useConfirm } from "@/composables/useConfirm";
import { useHotkeys } from "@/composables/useHotkeys";
import { useEncounterSite } from "@/composables/locations/useEncounterSite";
import { afterFightRoute } from "@/lib/locations/explore";
const { confirm } = useConfirm();
import { ref, computed, watch, onUnmounted, provide } from "vue";
import { useRouter, useRoute } from "vue-router";
import RunnerTopBar from "./RunnerTopBar.vue";
import { useMadeUpDraftStore } from "@/stores/ui/madeUpDraft";
import { useRunnerPanelFollow } from "@/composables/encounters/useRunnerPanelFollow";
import { rerollInitiativeConfirm } from "@/lib/encounters/rerollInitiativeConfirm";
import { failureLine } from "@/lib/encounters/fightWire";
import { useEncounter } from "@/composables/encounters/useEncounters";
import { useCombatExploration } from "@/composables/encounters/useCombatExploration";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useUpdateNpc } from "@/composables/npcs/useNpcs";
import { buildNpcSyncUpdate } from "@/lib/encounters/npcEncounterSync";
import { useEncounterLive } from "@/composables/encounters/useEncounterLive";
import { useTestRun } from "@/composables/encounters/useTestRun";
import { useFightCommands } from "@/composables/encounters/useFightCommands";
import type { FightLifecycleCommand } from "@/lib/encounters/fightWire";
import { RUNNER_STAND_INS, RUNNER_TAKE_TURN, autopilotDownTakesTurn, autopilotStopsAt, createRunnerTakeTurn, standInIdsOf } from "@/components/encounters/runnerResolve";
import { useCreatureTurns } from "@/composables/encounters/useCreatureTurns";
import { useRunnerAutopilot } from "@/composables/encounters/useRunnerAutopilot";
import { useToast } from "@/composables/useToast";
import { useCampaignStore } from "@/stores/campaign";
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
import ComplicationGeneratorDialog from "./ComplicationGeneratorDialog.vue";
import { useAskPrefill } from "@/ai/ask/screens/useAskPrefill";
import type { ComplicationMode } from "@/ai/useComplicationGeneration";
import RunnerBossMechanics from "./RunnerBossMechanics.vue";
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
import RunnerNotStarted from "./RunnerNotStarted.vue";

const store = useEncounterRunStore();
const router = useRouter();
const route = useRoute();
// The fight this runner was mounted for. The surface unmounts the runner when the route's id changes, and by then
// `route.params.id` already names the next fight, so anything sent while leaving must not read it.
const mountedFor = route.params.id as string;
const encounterId = computed(() => mountedFor);
const fightSite = useEncounterSite(encounterId);
const campaign = useCampaignStore();
const toast = useToast();
const { liveState, liveStateLoaded } = useEncounterLive(encounterId.value);
// The loaded flag and the row are shared by every screen, so right after switching fights they can still describe
// the last one, so a start waits for this.
const liveRowRead = computed(
  () => liveStateLoaded.value && (liveState.value === null || liveState.value.encounter_id === mountedFor),
);
// A rehearsal: started without a session, so the players are not shown it and it leaves no trace.
const run = useTestRun();
const testRun = computed(() => run.active());

// Every change to the fight goes to the server as a command (`store.dispatch`, queued behind what the screen
// shows at once); this keeps them moving and brings the server's answers back. It also sends the lifecycle
// commands below: starting, ending and abandoning. A fight the server will not take
// commands for any more (ended on another device, gone) leaves the runner.
const fight = useFightCommands(encounterId, {
  onLost: () => {
    releaseEncounterAudio();
    void router.push(`/encounters/${encounterId.value}`).then(() => fight.releaseFight());
  },
});

// Every panel that lists a creature's actions offers "Run this turn for me" through this (Runner, Play, phone). A
// failure shows on that creature's panel with no retry: asking again is a new request, which could play the turn twice.
const runnerTakeTurn = createRunnerTakeTurn(fight.takeTurn, (error) => failureLine("Couldn't run that turn.", error));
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

// Phone shell (below md): its own header, turn bar and tools sheet.
const isMobile = useIsMobile();

// What the side panel shows (#1437 t4): whoever's turn it is, unless the DM picks or pins someone. On a phone the
// sheet is only ever what the DM opened.
const activeId = () => store.activeCombatant?.instance_id ?? null;
const { selectedId, shownId, pinned, status, togglePin, backToTurn } = useRunnerPanelFollow({
  activeId,
  presentIds: () => store.combatants.map((c) => c.instance_id),
  follow: () => !isMobile.value,
});
const selectedTrapId = ref<string | null>(null);
// A trap on show is a passing pick too: the next turn takes the panel back.
watch(activeId, () => {
  if (!isMobile.value) selectedTrapId.value = null;
});
const returnTo = computed(() => {
  if (status.value !== "picked" && status.value !== "pinned") return null;
  return shownId.value === activeId() ? null : (store.activeCombatant?.name ?? null);
});

function selectFromList(id: string | null) {
  selectedTrapId.value = null;
  selectedId.value = id;
}

function showTurn() {
  selectedTrapId.value = null;
  backToTurn();
}

/** A trap on show drops a passing pick; a pin waits behind it and is back when the trap closes. */
function dropPassingPick() {
  if (!pinned.value) selectedId.value = null;
}

function closeDetail() {
  if (selectedTrapId.value !== null) selectedTrapId.value = null;
  else selectedId.value = null;
}
// Escape puts a picked combatant or trap away, the way the map's Play screen does; it is live only while one is picked.
useHotkeys(
  [{ combo: "escape", description: "Close the combatant on show", hidden: true, dismiss: true, handler: closeDetail }],
  { layer: "overlay", enabled: () => selectedId.value !== null || selectedTrapId.value !== null },
);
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

// The AI complication / reinforcement generator, opened from the header's More
// menu. Hidden, not disabled, when the campaign's AI is off.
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

// The spawn panel's "Ask the Familiar for a match" (#1437): the Reinforcements card, with the name and CR filled in.
const madeUp = useMadeUpDraftStore();
watch(
  () => madeUp.request,
  (request) => {
    if (!request) return;
    generatorSeed.value = { text: `${request.name}, CR ${request.cr}` };
    openGenerator("reinforcements");
  },
);

const { detailWidth, startMouse, startTouch } = useDetailResize(320);

/** The fight's heroes, for the headers' "who is here". */
const heroes = computed(() =>
  store.combatants.flatMap((c) =>
    c.type === "player" && c.party_member_id
      ? [{ partyMemberId: c.party_member_id, name: c.name, portraitUrl: c.portrait_url ?? null, portraitFocalPoint: c.portrait_focal_point ?? null }]
      : [],
  ),
);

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
// Fired on Start fight, test run or not: the music should come up when the
// fight starts, whether or not anyone is watching remotely.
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

const readyToStart = computed(() => liveRowRead.value && partyMembers.value !== undefined);

/** The `start` command, and the music once the fight has begun. */
async function sendStart(command: Extract<FightLifecycleCommand, { type: "start" }>) {
  await fight.lifecycle(command);
  if (store.encounterId === mountedFor) requestEncounterAudio();
}

// A fight already under way is not started again, so an intent that reaches one is only dropped.
if (store.started && route.query.start !== undefined) {
  const rest = { ...route.query };
  delete rest.start;
  delete rest.test;
  delete rest.surprised;
  void router.replace({ query: rest });
}

// A toast outlives this screen, so its Try again does nothing once the runner is gone.
let unmounted = false;

/** A failed lifecycle command: what did not happen, why, and the same thing again. */
function reportWithRetry(what: string, error: unknown, again: () => void) {
  toast.error(failureLine(what, error), undefined, {
    action: {
      label: "Try again",
      run: () => {
        if (!unmounted) again();
      },
    },
  });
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
    // A test run kills and reveals nobody.
    if (run.active()) return;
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

onUnmounted(() => {
  unmounted = true;
  store.setInitiativeRoller(null);
  // Leaving the runner mid-fight still gives the slot back. Without this the
  // battle music would follow the DM around the app with nothing left on screen
  // to stop it.
  releaseEncounterAudio();
});

/** The server rolls for everyone (`reshuffle_initiative`): no dice prompts, and a typed number is replaced like any other. */
async function handleRerollInitiative() {
  const ask = rerollInitiativeConfirm();
  const sure = await confirm(ask.message, ask.options);
  if (sure) store.reshuffleInitiative();
}

async function handleAbandon() {
  if (!await confirm("Abandon this run? Party HP and conditions will NOT be updated.")) return;
  await abandonRun();
}

async function abandonRun() {
  try {
    // Hit points and conditions stay as they were; the server clears the rolls, which belonged to this fight.
    await fight.lifecycle({ type: "abandon" });
  } catch (error) {
    reportWithRetry("Couldn't abandon the fight.", error, () => void abandonRun());
    return;
  }
  releaseEncounterAudio();
  fight.releaseFight();
  router.push(`/encounters/${encounterId.value}`);
}

async function handleEndCombat() {
  const ask = run.active()
    ? "End this test run? Nothing from it is saved to the party."
    : "End combat? Party HP, conditions, and curses will be updated.";
  if (!await confirm(ask)) return;
  await endFight();
}

async function endFight() {
  try {
    // The server writes what the fight leaves on each character, companion and the party's standing, from the
    // sheets as the players last changed them and the tokens as they stand (#1133 decision 7).
    await fight.lifecycle({ type: "end_combat", siteId: fightSite.value?.id ?? null });
  } catch (error) {
    reportWithRetry("Couldn't end the fight.", error, () => void endFight());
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
