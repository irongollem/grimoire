<template>
  <div class="flex flex-col h-full" :class="{ shake: isShaking }">
    <!-- Panel header -->
    <div class="shrink-0 flex items-center justify-between px-4 py-2.5 border-b border-border bg-card">
      <div class="flex items-center gap-2">
        <span v-if="liveState" class="relative flex h-2 w-2 shrink-0">
          <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-tone-success opacity-75" />
          <span class="relative inline-flex rounded-full h-2 w-2 bg-tone-success" />
        </span>
        <IconEncounter v-else class="h-3.5 w-3.5 text-muted-foreground/40" />
        <span class="text-label-lg font-bold text-foreground">ENCOUNTER</span>
      </div>
      <AppButton
        variant="ghost"
        size="icon-xs"
        icon-size="md"
        :icon="IconClose"
        tooltip="Close encounter panel"
        aria-label="Close encounter panel"
        @click="$emit('close')"
      />
    </div>

    <!-- Scrollable content -->
    <div class="flex-1 overflow-y-auto">
      <div class="p-3 space-y-3">

        <!-- No encounter in progress -->
        <div v-if="!liveState" class="text-center py-12 space-y-3">
          <IconEncounter class="h-8 w-8 text-muted-foreground/30 mx-auto" />
          <p class="text-body text-muted-foreground">No encounter in progress.</p>
          <p class="text-caption text-muted-foreground italic">Your DM will start a live encounter when combat begins.</p>
        </div>

        <template v-else>
          <!-- A save the DM asked of your character: it comes before anything else, since the DM is waiting on it. -->
          <PlayerEventSave />

          <!-- Your initiative — players roll their own each encounter (#504). Until
               they have, this is the one thing the panel asks of them, so it sits
               first and carries the only solid button. After the roll it settles
               into a line saying what happens next. -->
          <div
            v-if="myPlayer && showMyInitiative && myInitiative === null"
            class="space-y-3 rounded-lg border border-primary bg-primary/5 px-4 py-4"
          >
            <div>
              <p class="text-heading-sm font-bold text-foreground">Roll for initiative</p>
              <p class="text-caption text-muted-foreground">d20 {{ dexModLabel }} for {{ myPlayer.name }}</p>
            </div>
            <AppButton
              variant="primary"
              size="lg"
              block
              :icon="IconDice"
              icon-size="md"
              :loading="rollingInitiative"
              :disabled="rollingInitiative"
              :label="rollingInitiative ? 'Rolling…' : 'Roll initiative'"
              @click="rollMyInitiative"
            />
          </div>
          <div
            v-else-if="myPlayer && showMyInitiative"
            class="flex items-center gap-3 rounded-lg border border-border bg-card px-4 py-3"
          >
            <span class="text-title font-bold text-primary tabular-nums" aria-hidden="true">{{ myInitiative }}</span>
            <p class="text-body text-foreground">
              {{ myRolledInitiative === null ? `Your initiative is ${myInitiative}.` : `You rolled ${myInitiative}.` }}
              Waiting for the DM to start.
            </p>
          </div>

          <!-- View battle map: phones play on it too (#1125 decision 14) -->
          <AppButton
            v-if="canShowBattleMap"
            to="/play/encounter/map"
            variant="tinted"
            tone="primary"
            emphasis="soft"
            size="sm"
            :icon="IconMap"
            icon-size="md"
            label="View battle map"
          />

          <!-- Your Turn! banner -->
          <div
            v-if="isMyTurn && !isInLobby"
            class="flex items-center justify-center gap-2 rounded-lg border border-primary bg-primary/10 px-4 py-3 animate-pulse"
          >
            <IconEncounter class="h-4 w-4 text-primary shrink-0" />
            <span class="text-heading-sm font-bold text-primary">YOUR TURN!</span>
            <IconEncounter class="h-4 w-4 text-primary shrink-0" />
          </div>

          <TurnSavePrompts
            v-if="isMyTurn && !isInLobby"
            :prompts="turnPrompts"
            :results="turnResults"
            :rolling="rollingTurnSave"
            @roll="rollTurnSave"
          />

          <!-- Lobby header -->
          <div
            v-if="isInLobby"
            class="flex items-center gap-3 rounded-lg border border-tone-caution/30 bg-tone-caution/5 px-4 py-3"
          >
            <IconEncounter class="h-4 w-4 text-ink-caution/60 shrink-0" />
            <span class="text-heading-sm font-semibold text-ink-caution/80">Gathering Party…</span>
            <span class="text-caption text-muted-foreground italic ml-auto">DM is preparing</span>
          </div>

          <!-- Your companions — bench/unbench before the DM starts the encounter (#569).
               Writes combat_ready directly; the DM's runner reacts to the change live. -->
          <div
            v-if="isInLobby && myCompanions.length > 0"
            class="rounded-lg border border-tone-caution/30 bg-tone-caution/5 px-3 py-2.5 space-y-2"
          >
            <span class="text-label-lg font-semibold text-ink-caution/80">YOUR COMPANIONS</span>
            <div
              v-for="companion in myCompanions"
              :key="companion.id"
              class="flex items-center gap-2.5"
            >
              <div v-if="!lowArt" class="shrink-0 w-8 h-8 rounded-full overflow-hidden border border-border bg-muted">
                <FocalImage
                  :src="companion.portrait_url"
                  format="token"
                  :focal-point="companion.portrait_focal_point ?? null"
                  :placeholder="placeholderUrl('companion')"
                  record
                />
              </div>
              <span class="min-w-0 flex-1 text-body text-foreground truncate">{{ companion.name }}</span>
              <AppButton
                variant="subtle"
                size="caption"
                shape="pill"
                surface="muted"
                fill="muted"
                :active="companionCombatReady(companion)"
                role="switch"
                :aria-checked="companionCombatReady(companion)"
                :label="companionCombatReady(companion) ? 'Joining' : 'Elsewhere'"
                class="shrink-0"
                @click="toggleCompanionCombatReady(companion)"
              />
            </div>
          </div>

          <!-- Round + active turn header (full / compact variants, CSS picks which).
               Explicit !isInLobby (not v-else): the companions strip sits between
               this and the lobby header, and v-else would pair with *its* v-if. -->
          <template v-if="!isInLobby">
            <div class="round-header-full flex items-center justify-center flex-wrap gap-3 rounded-lg border border-primary/30 bg-primary/5 px-4 py-3">
              <div class="text-label-lg font-semibold text-muted-foreground">ROUND</div>
              <div class="text-title font-bold text-primary">{{ liveState.current_round }}</div>
              <div v-if="activeCombatant" class="ml-4 flex items-center gap-2 min-w-0">
                <span class="text-label-lg text-muted-foreground shrink-0">ACTIVE:</span>
                <span class="text-heading-sm font-bold text-foreground wrap-break-word min-w-0">
                  {{
                    activeCombatant.type === "monster" &&
                    (activeCombatant.reveal_state ?? "hidden") === "hidden"
                      ? "???"
                      : activeCombatant.name
                  }}
                </span>
              </div>
            </div>

            <div class="round-header-compact rounded-lg border border-primary/30 bg-primary/5 px-2.5 py-1.5 flex items-center gap-1.5 min-w-0">
              <span class="text-heading-sm font-bold text-primary shrink-0">{{ liveState.current_round }}:</span>
              <span class="text-caption font-semibold text-foreground truncate">
                {{
                  activeCombatant
                    ? (activeCombatant.type === "monster" && (activeCombatant.reveal_state ?? "hidden") === "hidden"
                        ? "???"
                        : activeCombatant.name)
                    : "—"
                }}
              </span>
            </div>
          </template>

          <!-- Turn timer (optional rule) — a shared soft countdown for the active turn -->
          <div v-if="turnTimerSeconds !== null && !isInLobby" class="flex items-center justify-center">
            <TurnTimer :seconds="turnTimerSeconds" :reset-key="turnResetKey" />
          </div>

          <!-- Player-visible narrative events — fired events with is_player_visible=true -->
          <template v-if="playerVisibleFiredEvents.length > 0 && !isInLobby">
            <div
              v-for="event in playerVisibleFiredEvents"
              :key="event.id"
              class="flex gap-2.5 items-start rounded-lg border border-tone-caution/40 bg-tone-caution/5 px-3 py-2.5"
            >
              <IconScrollText class="h-3.5 w-3.5 text-ink-caution/60 shrink-0 mt-0.5" />
              <div class="min-w-0">
                <p v-if="event.message" class="text-body text-foreground/90 italic leading-snug">
                  {{ event.message }}
                </p>
                <p
                  class="text-eyebrow text-ink-caution/70"
                  :class="event.message ? 'mt-1' : 'text-sm text-foreground'"
                >
                  {{ event.name }}
                </p>
              </div>
            </div>
          </template>

          <!-- Combatant list -->
          <EncounterCombatantList
            :visible-combatants="visibleCombatants"
            :active-instance-id="activeCombatant?.instance_id ?? null"
            :is-in-lobby="isInLobby"
            :health-vis="healthVis"
            :party-map="partyMap"
            @combatant-click="onCombatantClick"
          />
        </template>

      </div>
    </div>
  </div>

  <!-- Combatant lightbox — monsters, and NPCs the player has no roster entry for -->
  <EncounterCombatantLightbox :combatant="selectedCombatant" @close="tappedCombatant = null" />

  <!-- NPC lightbox — the richer view, for NPCs the party has already met -->
  <PlayerNpcLightbox :npc="selectedNpc" @close="tappedCombatant = null" />

  <!-- Party member / companion lightbox -->
  <PartyMemberLightbox :member="selectedMember" @close="selectedMemberCombatant = null" />
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useLowArt } from "@/composables/useLowArt";
import { IconClose, IconDice, IconEncounter, IconMap, IconScrollText } from '@/lib/icons';
import { usePlayerVisibleLocation } from "@/composables/locations/useLocations";
import { usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import { useUpdatePartyMember } from "@/composables/party/useParty";
import { useCompanions, useUpdateCompanion } from "@/composables/encounters/useCompanions";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import { liveState } from "@/composables/encounters/useEncounterLive";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import { initiativeRoll } from "@/rules/initiative";
import { useRollsAtTheRoll } from "@/composables/party/useRollsAtTheRoll";
import { sortCombatantsByInitiative } from "@/rules/combatantSort";
import { healthVisibilityOf } from "@/lib/healthVisibility";
import type { RunCombatant, HealthVisibility, FiredPlayerEvent } from "@/types/encounter.types";
import type { PlayerNpc } from "@/types/npc.types";
import type { Companion } from "@/types/companion.types";
import { usePlayerCombatPrefs } from "@/composables/player/usePlayerCombatPrefs";
import { useTurnChime } from "@/composables/player/useTurnChime";
import { useScreenShake } from "@/composables/useScreenShake";
import { useSharedNpcs } from "@/composables/npcs/useNpcs";
import { useParty } from "@/composables/party/useParty";
import { useTurnTimerConfig } from "@/composables/encounters/useTurnTimerConfig";
import PlayerEventSave from "@/components/player/PlayerEventSave.vue";
import TurnSavePrompts from "@/components/player/TurnSavePrompts.vue";
import { useTurnPrompts } from "@/composables/encounters/useEventSaves";
import PartyMemberLightbox from "@/components/player/PartyMemberLightbox.vue";
import EncounterCombatantList from "@/components/player/EncounterCombatantList.vue";
import PlayerNpcLightbox from "@/components/player/PlayerNpcLightbox.vue";
import EncounterCombatantLightbox from "@/components/player/EncounterCombatantLightbox.vue";
import TurnTimer from "@/components/encounters/TurnTimer.vue";
import FocalImage from "@/components/common/media/FocalImage.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useToast } from "@/composables/useToast";
import { takesPartInCombat } from "@/lib/encounters/companionCombat";
import { placeholderUrl } from "@/lib/placeholderFocalPoints";
import { primaryImage } from "@/lib/locations/mapStack";

defineEmits<{ close: [] }>();

const campaign = useCampaignStore();
const auth = useAuthStore();

// Battle map availability
// The battle location and the fired beats come from the player-safe projection: players cannot read the encounter row.
const battleLocationIdRef = computed(() => liveState.value?.location_id ?? "");
const { data: battleLocation } = usePlayerVisibleLocation(battleLocationIdRef);
const canShowBattleMap = computed(
  () =>
    !!liveState.value &&
    // A calibrated grid is enough (#1125 decision 14): `is_battle_map` no longer gates play. The Drawing counts as
    // well as the Picture (#884).
    !!primaryImage(battleLocation.value)?.calibration,
);
// Player-visible pre-scripted events — shown as narrative beats in the combat panel
const playerVisibleFiredEvents = computed<FiredPlayerEvent[]>(() =>
  liveState.value?.fired_player_events ? liveState.value.fired_player_events : [],
);

const { lowArt } = useLowArt();
const { turnAudioEnabled } = usePlayerCombatPrefs();
const { playTurnChime } = useTurnChime();
const { isShaking, triggerShake } = useScreenShake();

const healthVis = computed<HealthVisibility>(
  () => healthVisibilityOf(campaign.activeCampaign),
);

const sortedCombatants = computed(() =>
  liveState.value ? sortCombatantsByInitiative(liveState.value.combatants_live) : [],
);

const visibleCombatants = computed(() =>
  sortedCombatants.value.filter(
    (c) => c.type === "player" || (c.reveal_state ?? "hidden") !== "hidden",
  ),
);

const activeCombatant = computed(
  () => {
    const activeId = liveState.value?.active_combatant_instance_id;
    if (activeId) return sortedCombatants.value.find((c) => c.instance_id === activeId) ?? null;
    return sortedCombatants.value[liveState.value?.active_combatant_index ?? 0] ?? null;
  },
);

const myMemberId = computed(() => auth.linkedPartyMemberId);

const myPlayer = computed(
  () => sortedCombatants.value.find((c) => c.party_member_id === myMemberId.value) ?? null,
);

const isInLobby = computed(() => (liveState.value?.current_round ?? 1) === 0);

// ── Bench/unbench own companions from the lobby (#569) ──────────────────────
// Writes combat_ready directly to the companions row (RLS lets the owning
// player update their own companion); the DM's runner reacts to the change
// live while parked in the lobby. Local overrides keep the toggle snappy
// instead of waiting on the query invalidation round-trip.
const { data: companions } = useCompanions();
const { mutateAsync: updateCompanion } = useUpdateCompanion();
const toast = useToast();
const companionOverrides = ref<Record<string, boolean>>({});

const myCompanions = computed(() =>
  // A pet has no switch to flip: it never joins an encounter (#1115).
  (companions.value ?? []).filter(
    (c) => c.owner_party_member_id === myMemberId.value && takesPartInCombat(c),
  ),
);

function companionCombatReady(companion: Companion): boolean {
  return companionOverrides.value[companion.id] ?? companion.combat_ready;
}

async function toggleCompanionCombatReady(companion: Companion) {
  const next = !companionCombatReady(companion);
  companionOverrides.value[companion.id] = next;
  try {
    await updateCompanion({ id: companion.id, update: { combat_ready: next } });
  } catch (error) {
    companionOverrides.value[companion.id] = !next;
    toast.error(toast.fromError(error, "Couldn't change combat readiness."));
  }
}

// ── Turn timer (optional rule) — restarts whenever the DM advances the turn ──
const { turnTimerSeconds, turnResetKey } = useTurnTimerConfig(
  computed(() => liveState.value?.current_round ?? 0),
  computed(() => activeCombatant.value?.instance_id),
);

// ── Player-rolled initiative (#504) ─────────────────────────────────────────────
// The player rolls their own d20 + DEX. We write the total to their party_members
// row (RLS lets a player update their own character); the DM's runner ingests the
// change live and pushes it into the shared encounter state, which loops back here.
const { promptRoll } = usePromptedRoll();
const { mutateAsync: updateMyMember } = useUpdatePartyMember();
const rollingInitiative = ref(false);
// Local echo so the player sees their result instantly, before the DM's runner
// round-trips it back into the live combatant list.
const myRolledInitiative = ref<number | null>(null);

const myInitiative = computed<number | null>(
  () => myPlayer.value?.initiative ?? myRolledInitiative.value,
);
// Show the chip while gathering (lobby) or whenever this player still has no
// initiative — i.e. exactly the "prefilled + disabled" case players complained
// about is now a live Roll button instead.
const showMyInitiative = computed(() => isInLobby.value || myInitiative.value === null);
// The one initiative rule (#1149), fed this player's own combatant: its DEX (the Wild Shape
// form's while shaped), the bonus and Jack of All Trades the DM's runner put in `initiative_extra`,
// the 2024 Exhaustion penalty and check disadvantage. It is the number the DM's runner would roll
// for them. One value feeds both the button's label and the roll.
const { ruleset } = useTableRuleset();
const { data: partyList } = useParty();
// What the button shows: the number the conditions leave (the features' flat bonuses are already in `initiative_extra`). The
// features' own advantage and dice, and what worn gear adds, join when the roll is made, once the character's grants and gear are read, so the panel loads none at boot.
const withRolls = useRollsAtTheRoll();
const myInitiativeRoll = computed(() => (myPlayer.value ? initiativeRoll(myPlayer.value, ruleset.value) : null));
const rollModifier = computed(() => (myInitiativeRoll.value ? myInitiativeRoll.value.modifier : 0));
const dexModLabel = computed(() => (rollModifier.value >= 0 ? `+${rollModifier.value}` : `${rollModifier.value}`));

// A new encounter clears the local echo so a stale value can't linger.
watch(() => liveState.value?.encounter_id, () => { myRolledInitiative.value = null; });
// ...and so does the encounter ending: the DM re-running the same one opens a
// fresh lobby, and an old echo would read as a roll already made.
watch(() => liveState.value === null, (ended) => { if (ended) myRolledInitiative.value = null; });

async function rollMyInitiative() {
  const member = myPlayer.value;
  if (!member?.party_member_id || rollingInitiative.value) return;
  rollingInitiative.value = true;
  try {
    const character = (partyList.value ?? []).find((m) => m.id === member.party_member_id);
    if (!character) return;
    // The features decide the roll (Feral Instinct's advantage, a die); it waits for them rather than score on half of them.
    // `modifier` is the whole number the engine adds (what a feature adds flat is already in the combatant's `initiative_extra`),
    // so `args` takes the answer's bonus off again before adding it back.
    const result = await withRolls(character, (rolls) => {
      const { features, level, proficiencyBonus, abilityScores, toggles, items, wearing, rules, trackers } = rolls.creature();
      const answer = initiativeRoll({ ...member, features, level, proficiencyBonus, abilityScores, toggles, items, wearing, rules, trackers }, ruleset.value);
      return promptRoll({ counts: { 20: 1 }, label: "Initiative", ...rolls.args(answer, answer.modifier - answer.bonus) });
    });
    if (!result) return; // physical-dice prompt cancelled
    myRolledInitiative.value = result.total;
    try {
      await updateMyMember({
        id: member.party_member_id,
        update: { current_initiative: result.total },
      });
    } catch (error) {
      myRolledInitiative.value = null;
      toast.error(toast.fromError(error, "Couldn't save your initiative."));
    }
  } finally {
    rollingInitiative.value = false;
  }
}

const isMyTurn = computed(() => {
  if (!myPlayer.value || !liveState.value || isInLobby.value) return false;
  return activeCombatant.value?.instance_id === myPlayer.value.instance_id;
});

// The saves the character's own effects ask for at the edges of its turn: only on its own turn, only its own.
const myMember = computed(() => (partyList.value ?? []).find((m) => m.id === myMemberId.value) ?? null);
const {
  prompts: turnPrompts,
  results: turnResults,
  rolling: rollingTurnSave,
  roll: rollTurnSave,
} = useTurnPrompts({
  combatant: () => (isMyTurn.value ? myPlayer.value : null),
  member: () => myMember.value,
  turnKey: () => `${liveState.value?.current_round ?? 0}:${liveState.value?.active_combatant_instance_id ?? ""}`,
});

watch(isMyTurn, (now, prev) => {
  if (now && !prev) {
    triggerShake();
    if (turnAudioEnabled.value) playTurnChime();
  }
});

// Portrait / HP helpers via party map (passed to EncounterCombatantList)
const partyMap = computed(() => new Map(partyList.value?.map((m) => [m.id, m]) ?? []));

// Party member / companion lightbox
const selectedMemberCombatant = ref<RunCombatant | null>(null);
const selectedMember = computed(() => {
  const c = selectedMemberCombatant.value;
  if (!c) return null;
  const id = c.party_member_id ?? c.companion_id;
  return partyList.value?.find((m) => m.id === id) ?? null;
});

// NPC lightbox — the player-visible projection, NOT the raw `npcs` table. The
// raw query is DM-only: RLS gates it on the NPC's audience including this
// player, so an enemy the DM only revealed inside the encounter
// came back empty and the tap did nothing at all (#tap-to-enlarge).
const { data: sharedNpcs } = useSharedNpcs();

// The tapped combatant is stored raw and the lightbox choice is DERIVED, so a
// tap that lands before the sharedNpcs query resolves still upgrades to the
// rich NPC lightbox the moment the data arrives (instead of being locked into
// the bare fallback by a one-shot lookup at click time).
const tappedCombatant = ref<RunCombatant | null>(null);

// The richer NPC view — only for NPC-backed combatants the player-visible
// projection actually knows about (RLS/reveal gating lives in that query).
const selectedNpc = computed<PlayerNpc | null>(() => {
  const c = tappedCombatant.value;
  if (!c?.npc_id) return null;
  return sharedNpcs.value?.find((n) => n.id === c.npc_id) ?? null;
});

// Fallback lightbox for combatants the player has no roster entry for — the
// live combatant already carries the name and portrait the row is drawing, and
// the DM authorised showing it by setting reveal_state, so there's nothing to
// look up. This is the path that makes tapping an unmet enemy enlarge her face.
// Monsters, and NPCs the party hasn't met yet, stay here.
const selectedCombatant = computed<RunCombatant | null>(() =>
  selectedNpc.value ? null : tappedCombatant.value,
);

function onCombatantClick(combatant: RunCombatant) {
  if (combatant.party_member_id || combatant.companion_id) {
    selectedMemberCombatant.value = combatant;
    return;
  }
  tappedCombatant.value = combatant;
}
</script>

<style scoped>
.fade-enter-active,
.fade-leave-active { transition: opacity 0.2s ease; }
.fade-enter-from,
.fade-leave-to    { opacity: 0; }

/* ── Compact mode: panel narrower than 200px ─────────────────────────────── */
.round-header-compact { display: none; }

@container (max-width: 200px) {
  .round-header-full    { display: none; }
  .round-header-compact { display: flex; }
}
</style>
