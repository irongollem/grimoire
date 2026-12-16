<template>
  <!-- h-full: the player layout hands this page its whole main area (meta.fillsMain), which is not a flex column. -->
  <div class="flex h-full min-h-0 flex-col" data-testid="table-view">
    <SoloAiOff v-if="!campaign.canGenerate" class="m-4" />

    <template v-else>
      <SoloBar
        :campaign="campaign.activeCampaign?.name ?? ''"
        :character="characterName"
        :hit-points="member ? hitPoints : null"
        :credits="meterCredits"
        :turns="turns"
        :balance="balance"
        :leaving="leaving"
        :voices="voice.parts.value"
        :narrator-voice="narrator.voice.value"
        @voice="voice.setPart"
        @narrator-voice="chooseNarratorVoice"
        @leave="leave"
        @disclosure="disclosure.reopen"
        @credits="openOutOfCredits(1)"
      />

      <div v-if="!showAll && tabOptions.length > 1" class="shrink-0 border-b border-border bg-card px-3 py-2">
        <SegmentedControl :model-value="view" :options="tabOptions" @update:model-value="(next) => (tab = next)" size="md" block />
      </div>

      <div class="flex min-h-0 flex-1">
        <!-- Stays mounted behind its tab, so the bar's hit points keep coming from it. -->
        <aside
          v-if="member"
          v-show="showAll || view === 'sheet'"
          class="min-w-0 overflow-y-auto bg-card max-lg:flex-1 lg:w-72 lg:shrink-0 lg:border-r lg:border-border"
          aria-label="Your character"
        >
          <!-- On your turn in a fight the turn's own controls take the top of this column (frame 13). -->
          <div :id="FIGHT_SLOTS.turn" />
          <SoloSheet :member="member" :readonly="hasLeft" @hit-points="(now) => (hitPoints = now)" />
        </aside>

        <main v-show="view === 'story'" class="flex min-w-0 flex-1 flex-col" aria-label="The story">
          <ListSkeleton v-if="conversation.isLoading.value" variant="text" :count="3" class="m-4" />
          <div v-else-if="conversation.isError.value" class="m-4 flex flex-col items-start gap-2" role="alert">
            <p class="text-body text-destructive">This sitting could not be opened. It may have been removed, or belong to another campaign.</p>
            <AppButton to="/table" variant="outline" size="md" label="Back to the table" />
          </div>
          <template v-else>
            <!-- "When a map is on the table it sits above the story ... and nothing else moves." (frames 03 and 12) -->
            <!-- The strip is enough most of the time; the button lays the same live map over the whole screen
                 (the maintainer, 17 Nov 2026) and Escape or the button brings it back. -->
            <div v-show="inFight" :class="mapBoxClass">
              <div :id="FIGHT_SLOTS.map" class="size-full" />
              <AppButton variant="ghost" size="icon-sm" :icon="mapLarge ? IconMinimize : IconMaximize" :tooltip="mapLarge ? 'Back to the story' : 'Larger map'" :aria-label="mapLarge ? 'Make the map small again' : 'Make the map larger'" :class="['absolute top-2 right-2 z-10', CARD_OVERLAY_ACTION, 'text-white hover:text-white']" data-testid="solo-map-size" @click="mapLarge = !mapLarge" />
            </div>
            <!-- Outside a fight the place's own map stays there: "you are always somewhere". It is mounted even
                 while hidden, because it is what finds out whether the place has a map at all. -->
            <div v-if="member && !inFight && !hasLeft" v-show="placeHasMap" :class="mapBoxClass" data-testid="solo-place-map">
              <SoloPlaceMap :place-id="sceneId" :member="member" :party="atTable" :here="scene.here.data.value ?? []" :busy="turn.busy.value || asked !== null" @go="onGo" @has-map="(shown) => (placeHasMap = shown)" />
              <AppButton variant="ghost" size="icon-sm" :icon="mapLarge ? IconMinimize : IconMaximize" :tooltip="mapLarge ? 'Back to the story' : 'Larger map'" :aria-label="mapLarge ? 'Make the map small again' : 'Make the map larger'" :class="['absolute top-2 right-2 z-10', CARD_OVERLAY_ACTION, 'text-white hover:text-white']" data-testid="solo-map-size" @click="mapLarge = !mapLarge" />
            </div>
            <SoloStory
              :items="story"
              :colours="colours"
              :portraits="portraits"
              :character="characterName"
              :failure="turn.failure.value"
              :running="turn.busy.value"
              :doing="turn.doing.value"
              :voices="voice.parts.value"
              @replay="onReplay"
              @resend="turn.resend()"
              @credits="openOutOfCredits(1)"
            />
            <div class="shrink-0 px-4 pt-1 pb-3">
              <div :id="FIGHT_SLOTS.roll" />
              <SoloRollAsk
                v-if="asked && !hasLeft"
                :ask="asked"
                :bonus="check?.bonus ?? null"
                :modes="check?.modes"
                :reasons="check?.reasons"
                :one-shots="check?.oneShots"
                :offers="check?.offers"
                :dice="check?.dice"
                :floor="check?.floor"
                :busy="turn.busy.value"
                @roll="(answer) => sendTurn(ROLL_MODE, '', answer)"
              />
              <!-- The characters are about to go on talking among themselves: said once, with the way to take the floor. -->
              <p v-if="goingOn && !hasLeft" class="flex items-center gap-2 pb-1 text-caption text-muted-foreground" role="status" data-testid="solo-going-on">
                They go on talking.
                <AppButton variant="link" size="inline" label="Step in" @click="stepIn" />
              </p>
              <SoloLongSitting v-if="offersNew" :leaving="leaving" @begin="leave" @not-now="putOff" />
              <SoloLeft v-if="hasLeft" />
              <SoloComposer
                v-else
                :character="characterName"
                :running="turn.busy.value"
                :fight="composerFight"
                :can-correct="turns > 0"
                @submit="onSubmit"
                @pass="onPass"
                @stop="onStop"
                @writing="(has) => (writing = has)"
              />
            </div>
          </template>
        </main>

        <aside v-show="showAll || view === 'scene' || (wide && view === 'story')" class="min-w-0 overflow-y-auto bg-card max-md:flex-1 md:w-80 md:shrink-0 md:border-l md:border-border" aria-label="The scene">
          <!-- In a fight the fight's own list comes first: who is in it, in turn order (frame 12). The scene stays
               under it: whoever is in the room and not in the fight is still there, and vanished from the page when
               the list took the whole column. -->
          <div :id="FIGHT_SLOTS.roster" :class="inFight ? 'border-b border-border' : ''" />
          <SoloScene :place-id="sceneId" :place-name="scene.place.data.value?.name ?? null" :here="scene.here.data.value ?? []" :party="atTable" :pressure="hasLeft ? null : pressure" :after="after" :place-summary="placeSummary" :recorded="recorded" />
        </aside>
      </div>

      <SoloFightStage
        v-if="inFight && fight && member"
        :encounter-id="fight.encounterId"
        :member="member"
        :slots="FIGHT_SLOTS"
        :helper-turn="onHelperTurn"
        :foe-line="onFoeLine"
        ref="stage"
        @turn="(state) => (fightTurn = state)"
        @lines="noteBoard"
        @over="onFightOver"
        @lost="onFightLost"
      />

      <SoloDisclosure :open="disclosure.open.value" @accept="disclosure.accept" @decline="declineDisclosure" />
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useQueryClient } from "@tanstack/vue-query";
import AppButton from "@/components/common/controls/AppButton.vue";
import { CARD_OVERLAY_ACTION } from "@/components/common/controls/appButtonVariants";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import ListSkeleton from "@/components/common/feedback/ListSkeleton.vue";
import SoloAiOff from "@/aiTable/components/solo/SoloAiOff.vue";
import SoloBar from "@/aiTable/components/solo/SoloBar.vue";
import SoloComposer from "@/aiTable/components/solo/SoloComposer.vue";
import SoloLeft from "@/aiTable/components/solo/SoloLeft.vue";
import SoloLongSitting from "@/aiTable/components/solo/SoloLongSitting.vue";
import SoloDisclosure from "@/aiTable/components/solo/SoloDisclosure.vue";
import SoloFightStage from "@/aiTable/components/solo/SoloFightStage.vue";
import SoloPlaceMap from "@/aiTable/components/solo/SoloPlaceMap.vue";
import SoloRollAsk from "@/aiTable/components/solo/SoloRollAsk.vue";
import SoloSheet from "@/aiTable/components/solo/SoloSheet.vue";
import SoloScene from "@/aiTable/components/solo/SoloScene.vue";
import SoloStory from "@/aiTable/components/solo/SoloStory.vue";
import { useAiCredits } from "@/composables/ai/useAiCredits";
import { useOutOfCredits } from "@/composables/ai/useOutOfCredits";
import { FIGHT_SLOTS, useTableFightState } from "@/aiTable/composables/useTableFightState";
import { useSittingLifecycle } from "@/aiTable/composables/useSittingLifecycle";
import { keepBoardLines, useTableConversation } from "@/aiTable/composables/useTableConversation";
import { usePlayedCharacter } from "@/aiTable/composables/usePlayedCharacter";
import { useTableAddress } from "@/aiTable/composables/useTableAddress";
import { useTableDisclosure } from "@/aiTable/composables/useTableDisclosure";
import { useTableGoingOn } from "@/aiTable/composables/useTableGoingOn";
import { useTableCheck } from "@/aiTable/composables/useTableCheck";
import { useTableNarratorVoice, type NarratorVoice } from "@/composables/voices/useTableNarratorVoice";
import { useToast } from "@/composables/useToast";
import { useTodayWeather, useWeatherHazards } from "@/composables/calendar/useTodayWeather";
import { tableSky } from "@/aiTable/lib/tableSky";
import { useTablePlays } from "@/aiTable/composables/useTablePlays";
import { useTableSeats } from "@/aiTable/composables/useTableSeats";
import { useTableScene } from "@/aiTable/composables/useTableScene";
import { TABLE_SESSIONS_KEY } from "@/aiTable/composables/useTableSessions";
import { useTableSpeech } from "@/aiTable/composables/useTableSpeech";
import { useTableStory } from "@/aiTable/composables/useTableStory";
import { useTableTabs } from "@/aiTable/composables/useTableTabs";
import { useTableTurn } from "@/aiTable/composables/useTableTurn";
import { useAbove } from "@/composables/useBreakpoint";
import { useHotkeys } from "@/composables/useHotkeys";
import { IconMaximize, IconMinimize } from "@/lib/icons";
import type { BoardLine } from "@/aiTable/lib/fight/boardLines";
import { placeSummaryFor } from "@/aiTable/lib/placeKnown";
import { useSharedLocations } from "@/composables/locations/useLocations";
import type { PlayMode, RollAsk, TablePressure } from "@/aiTable/lib/soloTypes";
import { useCampaignStore } from "@/stores/campaign";
import { useTableUiStore } from "@/aiTable/public/table";

const route = useRoute();
const router = useRouter();
const campaign = useCampaignStore();
const queryClient = useQueryClient();
const wide = useAbove("md");
// Three columns need room for a story that is never narrower than about 28rem: below `lg` the sheet is a tab.
const showAll = useAbove("lg");
const hitPoints = ref<{ current: number; max: number } | null>(null);
const tableUi = useTableUiStore();
const disclosure = useTableDisclosure();
const { openOutOfCredits } = useOutOfCredits();
const { balance: rawBalance } = useAiCredits();
const balance = computed(() => rawBalance.value ?? null);

const campaignId = computed(() => campaign.activeCampaignId);
const { param, openedId, newCharacterId, newPlaceId, historyId, startPlaceId, reread } = useTableAddress();
// Where the party stands is the campaign's: the server writes it the moment the Narrator moves the party, and the
// campaign doorbell refreshes this row on every tab. Only a new sitting's chosen place is shown before its first turn.
const sceneId = computed(() => startPlaceId.value ?? campaign.activeCampaign?.current_location_id ?? null);
/** The server has already written a place to the campaign: put it in the store's row now, so the screen need not wait for the ring. */
function partyIsAt(placeId: string): void {
  if (campaign.activeCampaign) campaign.activeCampaign = { ...campaign.activeCampaign, current_location_id: placeId };
}
// The clock the scene runs against: from the stored sitting when one is opened, then from each kept turn.
const pressure = ref<TablePressure | null>(null);
// The roll the table is waiting for: from the stored sitting, then from the turn that asks. The card shows it.
const asked = ref<RollAsk | null>(null);
// A roll carries no words, so the say/do mode of its turn changes nothing the server reads.
const ROLL_MODE: PlayMode = "do";

const scene = useTableScene(sceneId, campaignId);
const conversation = useTableConversation(historyId, campaignId);
// A sitting that was left is read only: the server refuses its turns, and the page does not offer to send one.
const hasLeft = computed(() => {
  const sitting = conversation.data.value?.sitting;
  return sitting !== undefined && sitting.left_at !== null;
});

const fightState = useTableFightState({
  closed: () => hasLeft.value || conversation.isLoading.value || conversation.isError.value,
  characterName: () => characterName.value,
  noteBoard: (lines, byServer) => noteBoard(lines, byServer),
  aftermath: () => turn.aftermath(),
});
const { fight, fightTurn, inFight, composerFight, onFightOver, onFightLost, onFightSet } = fightState;
const stage = ref<InstanceType<typeof SoloFightStage> | null>(null);

// The weather where the story stands, from the campaign's own weather system: the Narrator is told it with every turn.
const skyNow = useTodayWeather({ placeId: () => sceneId.value });
const skyDangers = useWeatherHazards({ placeId: () => sceneId.value });
const sky = () => tableSky(skyNow.value === null ? null : skyNow.value.weather, skyDangers.value);
// The Narrator's voice is the table's: what the host chose on the door page for a new one, the row's own after.
const tableId = ref<string | null>(openedId());
// The Narrator's voice for this table, and the player's way of changing it. A failed change is said, not thrown.
const toast = useToast();
const narrator = useTableNarratorVoice(tableId);
async function chooseNarratorVoice(next: NarratorVoice): Promise<void> {
  try {
    await narrator.choose(next);
  } catch (error) {
    toast.error(error instanceof Error ? error.message : "The Narrator's voice could not be changed.");
  }
}

const { goingOn, writing, stepIn, watchOn } = useTableGoingOn({
  busy: () => inFight.value || asked.value !== null || hasLeft.value,
  speaking: () => voice.speaking.value,
  running: () => turn.busy.value,
  listen: () => turn.listen(),
});

const turn = useTableTurn({
  campaignId: () => campaignId.value,
  sessionId: openedId(),
  // A turn the server is still answering that this screen is not reading: the sitting was reopened mid-turn (#1401).
  runningElsewhere: () => !turn.running.value && conversation.data.value?.sitting.turn_running === true,
  characterId: () => newCharacterId.value,
  startLocationId: () => newPlaceId.value,
  narratorVoice: () => narrator.voice.value,
  sky,
  // In a fight every message carries what the player's turn still holds, and a ruling comes back for the board.
  fightTurn: () => fightTurn.value,
  onFightChange: (change) => stage.value?.apply(change),
  onSession: (id, placeId) => {
    tableUi.setTablePlaySession(id);
    // The place the server actually has the party at (a chosen start place it could not write never arrives here), so the store never claims one the server did not write.
    if (placeId !== undefined) partyIsAt(placeId);
    startPlaceId.value = null;
    if (route.params.sessionId !== id) void router.replace({ name: "table-session", params: { sessionId: id } });
  },
  onScene: (arrived) => {
    startPlaceId.value = null;
    partyIsAt(arrived.id);
    scene.refresh();
  },
  onPressure: (now) => (pressure.value = now),
  onFight: onFightSet,
  onAskRoll: (ask) => (asked.value = ask),
  onDone: (floor) => {
    watchOn(floor);
    // Characters who speak are placed with the party at the end of a turn; the balance and the list of sittings moved.
    scene.refresh();
    void queryClient.invalidateQueries({ queryKey: ["ai-credit-balance"] });
    void queryClient.invalidateQueries({ queryKey: [TABLE_SESSIONS_KEY] });
  },
});
// A new table gets its id from its first turn, and the page may be moved to another table while mounted.
watch(
  () => turn.sessionId.value,
  (id) => (tableId.value = id),
);

// The turn that was being answered elsewhere has settled and the stored story now holds it: what a turn's end refreshes
// on this screen (the scene's people, the balance, the list of sittings) is refreshed here too.
watch(
  () => conversation.data.value?.sitting.turn_running === true,
  (now, before) => {
    if (!before || now) return;
    scene.refresh();
    void queryClient.invalidateQueries({ queryKey: ["ai-credit-balance"] });
    void queryClient.invalidateQueries({ queryKey: [TABLE_SESSIONS_KEY] });
  },
);

// The map in its strip above the story, or laid over the whole screen.
const mapLarge = ref(false);
const mapBoxClass = computed(() => (mapLarge.value ? "fixed inset-0 z-50 bg-[#0b0b10]" : "relative h-[40%] min-h-56 shrink-0 border-b border-border"));
useHotkeys([{ combo: "escape", description: "Make the map small again", hidden: true, dismiss: true, handler: () => (mapLarge.value = false) }], { layer: "overlay", enabled: mapLarge });

const { voice, onReplay, restart: restartSpeech } = useTableSpeech({
  campaignId: () => campaignId.value,
  sessionId: () => turn.sessionId.value,
  live: () => turn.live.value,
  played: () => (member.value ? { id: member.value.id, name: member.value.name } : null),
});

// A new sitting begins with the Dungeon Master setting the scene, not with an empty page waiting for the player.
// Only once the disclosure has been read: nothing is sent to the model before the player knows who answers.
function openScene(): void {
  if (param.value === "new" && newCharacterId.value !== null && campaignId.value !== null && disclosure.hasBeenTold.value) void turn.open();
}
// On arrival, and again the moment the first-visit disclosure is accepted or the campaign becomes known.
watch([() => disclosure.hasBeenTold.value, campaignId], openScene, { immediate: true });

// The place's own map, above the story while there is no fight. It is mounted even while hidden, because it is what
// finds out whether the place has a map at all.
const placeHasMap = ref(false);
const { sendTurn, onGo, onSubmit, onHelperTurn, onFoeLine, onStop, onPass } = useTablePlays({
  turn,
  pressure,
  characterName: () => characterName.value,
  stepIn,
  yourFightTurn: () => composerFight.value?.yours === true,
  spendWords: () => stage.value?.spendWords(),
});

// The address changed under a mounted page (another sitting, or a new one): start over. The id this screen created
// itself is already the turn's own, so that replace changes nothing.
watch(param, () => {
  if (turn.sessionId.value === openedId()) return;
  turn.reset(openedId());
  reread();
  pressure.value = null;
  fight.value = null;
  asked.value = null;
  restartSpeech();
  openScene();
});

// What the board of a fight writes is the page's own and is never sent to the Dungeon Master, so it is kept beside
// the turns (`agent_board_lines`) with how many turns had been played, and put back among them when the sitting is
// reopened. A line that could not be kept is still on the page now; it is reported, and missing after a reload.
function noteBoard(lines: readonly BoardLine[], byServer: boolean): void {
  turn.note(lines, byServer);
  const id = turn.sessionId.value;
  if (id === null || lines.length === 0) return;
  const stored = conversation.data.value;
  const after = (stored ? stored.turns : 0) + turn.turnsKept.value;
  keepBoardLines(id, after, lines, byServer);
}
watch(
  () => conversation.data.value,
  (stored) => {
    if (stored) pressure.value = stored.sitting.pressure;
    if (stored) fight.value = stored.sitting.fight;
    // A turn already sent on this screen decided what is asked: the snapshot may be older than it.
    if (stored && turn.live.value.length === 0) turn.setAsked(stored.sitting.pending_roll);
  },
);

const { story, recorded, turns, colours, portraits } = useTableStory(() => conversation.data.value?.items, () => turn.live.value, campaignId);
const meterCredits = computed(() => Math.floor((conversation.data.value?.sitting.credits_spent ?? 0) + turn.credits.value));

const { member, characterName, after } = usePlayedCharacter({
  storedId: () => conversation.data.value?.sitting.party_member_id,
  newId: () => newCharacterId.value,
  sessionId: () => turn.sessionId.value,
});
// What the played character knows of the place is what the player projection returns for them (play-as names them).
const knownPlaces = useSharedLocations();
const placeSummary = computed(() => placeSummaryFor(knownPlaces.data.value, sceneId.value));
const check = useTableCheck(member, asked);
// The rest of the party who sit at this sitting: what the seats say, and everyone for a sitting that has none.
const { present: atTable } = useTableSeats(() => turn.sessionId.value, () => member.value?.id ?? null);

const { tab, view, tabOptions } = useTableTabs({ showAll, wide, hasSheet: () => member.value !== null, asking: () => asked.value !== null });

const { leaving, offersNew, putOff, leave } = useSittingLifecycle({
  campaignId: () => campaignId.value,
  sessionId: () => turn.sessionId.value,
  sitting: () => conversation.data.value?.sitting,
  hasLeft: () => hasLeft.value,
  inFight: () => inFight.value,
  running: () => turn.busy.value,
  asking: () => asked.value !== null,
  turns: () => turns.value,
  failure: () => turn.failure.value,
  stopTurn: () => turn.stop(),
  stopVoice: () => voice.stop(),
});

function declineDisclosure(): void {
  // Not told yet and not wanting to be: nobody sits at a table they were not told about.
  if (!disclosure.hasBeenTold.value) void router.push("/table");
  else disclosure.dismiss();
}
</script>
