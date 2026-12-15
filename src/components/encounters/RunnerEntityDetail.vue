<template>
  <div v-if="selectedCombatant || selectedTrap" class="detail-panel">
    <RunnerTrapDetail
      v-if="!selectedCombatant && selectedTrap"
      :key="selectedTrap.id"
      :trap="selectedTrap"
      :chat-silent="hidden"
      @close="emit('close')"
    />

    <!-- Combatant detail (roll banner, modes, stat block) -->
    <template v-if="selectedCombatant">

    <RunnerPanelHead
      :combatant="selectedCombatant"
      :descriptor="descriptor"
      :status="status"
      :return-to="returnTo"
      :closable="closable"
      @toggle-pin="emit('toggle-pin')"
      @back-to-turn="emit('back-to-turn')"
      @close="emit('close')"
      @remove="removeFromFight"
    />

    <!-- The roll's answer is the head ribbon's: it stays put while the card below scrolls, so a skill rolled far down a long
         card shows its result without a scroll back up. -->
    <div class="shrink-0" data-testid="detail-roll">
      <RunnerRollBanner :last-check="lastCheck" />

      <RunnerRollModeToggle :roll-mode="rollMode" @update:roll-mode="rollMode = $event" />
    </div>

    <!-- Everything under the ribbon scrolls as one: a short window leaves the stat block its share instead of clipping it. -->
    <div ref="body" class="detail-body" data-testid="detail-body">
    <RunnerManageBlock
      :combatant="selectedCombatant"
      :monsters="monsters"
      :party-members="partyMembers"
      :companions="companions ?? []"
    />

    <!-- Only the creature whose turn it is: a turn belongs to one creature, whatever else is on show. -->
    <RunnerTurnSection
      v-if="isActive"
      :key="selectedCombatant.instance_id"
      :combatant="selectedCombatant"
      :party-members="partyMembers"
      :has-map="hasMap"
      @back-to-start="emit('back-to-start')"
    />

    <!-- One panel per creature, keyed by it: an open resolve panel or spell belongs to nobody else. -->
    <!-- Monster -->
    <RunnerMonsterPanel
      v-if="selectedCombatant.type === 'monster' && selectedMonster"
      :key="selectedCombatant.instance_id"
      :combatant="selectedCombatant"
      :monster="selectedMonster"
      @roll-d20="rollD20"
      @spend-legendary="store.spendLegendaryActions(selectedCombatant!.instance_id, $event)"
    />

    <!-- NPC -->
    <RunnerNpcPanel
      v-else-if="selectedCombatant.type === 'monster' && selectedNpc"
      :key="selectedCombatant.instance_id"
      :combatant="selectedCombatant"
      :npc="selectedNpc"
      @roll-d20="rollD20"
    />

    <!-- Companion -->
    <RunnerCompanionPanel
      v-else-if="selectedCombatant.type === 'player' && selectedCompanion"
      :key="selectedCombatant.instance_id"
      :combatant="selectedCombatant"
      :companion="selectedCompanion"
      @roll-d20="rollD20"
    />

    <!-- Player -->
    <RunnerPcPanel
      v-else-if="selectedCombatant.type === 'player' && selectedMember"
      :key="selectedCombatant.instance_id"
      :combatant="selectedCombatant"
      :member="selectedMember"
      :monsters="monsters"
      @roll-d20="rollD20"
      :chat-silent="hidden"
      @roll-damage="rollActionDamage"
      @damage-rolled="onPcDamageRolled"
      @roll-spell="rollSpellDamage"
      @roll-spell-save="announceSpellSave"
    />

    <template v-else>
      <div class="detail-scroll">
        <p class="detail-empty">No stat block available.</p>
      </div>
    </template>
    </div>

    </template><!-- end v-if="selectedCombatant" -->

  </div>
</template>

<script setup lang="ts">
import { ref, computed, provide, watch } from "vue";
import { RUNNER_ROLL_CONTEXT } from "@/components/encounters/runnerResolve";
import RunnerTrapDetail from "@/components/encounters/RunnerTrapDetail.vue";
import RunnerRollBanner from "@/components/encounters/RunnerRollBanner.vue";
import RunnerRollModeToggle from "@/components/encounters/RunnerRollModeToggle.vue";
import type { CheckMode } from "@/components/encounters/RunnerRollModeToggle.vue";
import RunnerMonsterPanel from "@/components/encounters/RunnerMonsterPanel.vue";
import RunnerNpcPanel from "@/components/encounters/RunnerNpcPanel.vue";
import RunnerCompanionPanel from "@/components/encounters/RunnerCompanionPanel.vue";
import RunnerPcPanel from "@/components/encounters/RunnerPcPanel.vue";
import RunnerPanelHead from "@/components/encounters/RunnerPanelHead.vue";
import RunnerManageBlock from "@/components/encounters/RunnerManageBlock.vue";
import RunnerTurnSection from "@/components/encounters/RunnerTurnSection.vue";
import { useConfirm } from "@/composables/useConfirm";
import { useRunnerRollVisibility } from "@/composables/encounters/useRunnerRollVisibility";
import { combatantDescriptor } from "@/lib/encounters/combatantDescriptor";
import { monsterBehind } from "@/rules/fight/madeUpCreature";
import type { PanelFollowStatus } from "@/lib/encounters/panelFollow";
import { useMemberClassLabels } from "@/composables/party/useMemberClassLabels";
import { COMPANION_TYPE_LABELS } from "@/types/companion.types";
import type { Monster } from "@/types/monster.types";
import type { PartyMember } from "@/types/party.types";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { useCompanions } from "@/composables/encounters/useCompanions";
import { useCampaignMessages } from "@/composables/campaign/useCampaignMessages";
import { useChatSendFailure } from "@/composables/campaign/chatSendErrors";
import { parseExpression } from "@/lib/dice/dice";
import { parsedTermsToCounts, useRunnerRolls } from "@/composables/encounters/useRunnerRolls";
import { useMemberGrants } from "@/composables/features/useGrantedClassFeatures";
import type { D20Extras } from "@/rules/d20";
import { memberD20Extras, wornForm } from "@/composables/encounters/runnerD20";
import { gearSettled } from "@/composables/party/d20Gear";
import { useWornGear } from "@/composables/party/useWornGear";
import { useCarryBurden } from "@/composables/party/useCarryBurden";
import { rollParsed } from "@/lib/dice/roller";
import type { RollResult } from "@/lib/dice/roller";
import { usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import type { Spell as SpellType } from "@/types/spell.types";

const { selectedId, selectedTrapId, monsters, partyMembers, status = null, returnTo = null, closable = true, hasMap = false } = defineProps<{
  selectedId: string | null;
  selectedTrapId: string | null;
  monsters: Monster[];
  partyMembers: PartyMember[];
  /** Whether the panel follows the turn; null where nothing does (the phone). */
  status?: PanelFollowStatus | null;
  /** Whose turn it is, when the panel shows someone else. */
  returnTo?: string | null;
  closable?: boolean;
  /** The fight has a map, so the turn section shows its Move line. */
  hasMap?: boolean;
}>();

const emit = defineEmits<{
  close: [];
  "toggle-pin": [];
  "back-to-turn": [];
  "back-to-start": [];
}>();

const store = useEncounterRunStore();
const { sendRoll, sendSystemMessage } = useCampaignMessages();
const { reportChatFailure } = useChatSendFailure();
const { data: companions } = useCompanions();

// ── Trap detail (RunnerTrapDetail) ───────────────────────────────────────────

const selectedTrap = computed(() =>
  store.traps.find((t) => t.id === selectedTrapId) ?? null,
);

// ── Roll check state ──────────────────────────────────────────────────────────

// Whether the DM's rolls stay off the chat is the bar's chip, one setting for the app; a roll reads it as it is made.
const { hidden } = useRunnerRollVisibility();
const rollMode = ref<CheckMode>("normal");

// Stat-block actions roll through the resolve panel, which reads the DM's mode and chat setting from here.
provide(RUNNER_ROLL_CONTEXT, { rollMode, silent: computed(() => hidden.value) });

const { promptRoll } = usePromptedRoll();
const { lastCheck, rollD20, rollActionDamage, onPcDamageRolled } = useRunnerRolls({
  senderName: () => selectedCombatant.value?.name ?? "Encounter",
  rollMode,
  silent: () => hidden.value,
  combatant: () => selectedCombatant.value,
  extras: selectedExtras,
});

async function postRollToChat(result: RollResult, senderName: string) {
  if (hidden.value) return;
  await sendRoll(result, null, senderName).catch((e) =>
    reportChatFailure(e, "post the roll to the chat"),
  );
}

async function rollSpellDamage(spell: SpellType) {
  const rolls = spell.damage_rolls;
  if (!rolls?.length) return;
  const combined = rolls.reduce<{ terms: { count: number; sides: number }[]; modifier: number }>(
    (acc, roll) => {
      const parsed = parseExpression(roll.dice);
      if (parsed) { acc.terms.push(...parsed.terms); acc.modifier += parsed.modifier; }
      return acc;
    },
    { terms: [], modifier: 0 },
  );
  const diceLabel = rolls.map((r) => `${r.dice}${r.type ? " " + r.type : ""}`).join(" + ");
  const label = `${spell.name} (${diceLabel})`;
  const counts = parsedTermsToCounts(combined.terms);
  if (Object.keys(counts).length === 0) {
    const { total, breakdown } = rollParsed(combined);
    lastCheck.value = { total, label, modifier: 0, d20: breakdown[0]?.val ?? total, isCrit: false, isFumble: false, hidden: hidden.value };
    void postRollToChat(
      { total, label, modifier: 0, breakdown, isCrit: false, isFumble: false },
      selectedMember.value?.name ?? "Player",
    );
    return;
  }
  const r = await promptRoll({
    counts,
    modifier: combined.modifier,
    label,
    senderName: selectedMember.value?.name ?? "Player",
    silent: hidden.value,
  });
  if (!r) return;
  lastCheck.value = { total: r.total, label, modifier: 0, d20: r.breakdown[0]?.val ?? r.total, isCrit: false, isFumble: false, hidden: hidden.value };
}

/** Announce a spell's saving throw (DC + ability) into chat so the table can roll against it. */
async function announceSpellSave(spell: SpellType, dc: number) {
  if (hidden.value) return;
  const ability = spell.save_attribute ?? "";
  const effect =
    spell.save_effect === "half" ? " (half on save)"
    : spell.save_effect === "negates" ? " (negates on save)"
    : "";
  // Best-effort announcement — sendSystemMessage no-ops without a campaign.
  await sendSystemMessage(
    `casts ${spell.name} · DC ${dc} ${ability} saving throw${effect}`,
    selectedMember.value?.name ?? selectedCombatant.value?.name ?? "Player",
  ).catch((e) => reportChatFailure(e, "announce the saving throw in the chat"));
}

// The body scrolls under the head, so a new creature opens at its top, not wherever the last one was left.
const body = ref<HTMLElement | null>(null);
watch(
  () => [selectedId, selectedTrapId],
  () => {
    if (body.value) body.value.scrollTop = 0;
  },
);

// ── Combatant selection ───────────────────────────────────────────────────────

const selectedCombatant = computed(() =>
  store.sortedCombatants.find((c) => c.instance_id === selectedId) ?? null,
);

// A made-up creature (#1437) has no bestiary row: its monster is built from the block it carries.
const selectedMonster = computed(() => (selectedCombatant.value ? monsterBehind(selectedCombatant.value, monsters) : null));

const selectedNpc = computed(() => {
  if (!selectedCombatant.value?.npc_id) return null;
  return store.availableNpcs.find((n) => n.id === selectedCombatant.value!.npc_id) ?? null;
});

const selectedMember = computed(() => {
  if (!selectedCombatant.value?.party_member_id) return null;
  return partyMembers.find((m) => m.id === selectedCombatant.value!.party_member_id) ?? null;
});

// A character's features join its d20 rolls (Jack of All Trades, a feature's advantage or bonus). The roll waits for the grants
// to settle rather than score on a half-loaded answer; a monster, NPC or companion holds none.
const grants = useMemberGrants(() => (selectedCombatant.value?.type === "player" ? selectedMember.value : null));
const { wornGearFor, isReady: gearReady } = useWornGear();
const { burdenOfGranted } = useCarryBurden();
async function selectedExtras(): Promise<D20Extras> {
  const m = selectedCombatant.value?.type === "player" ? selectedMember.value : null;
  if (!m) return {};
  await grants.settled();
  await gearSettled(gearReady);
  return memberD20Extras(m, grants.granted.value, wornForm(selectedCombatant.value!, monsters), { worn: wornGearFor(m.id), ready: gearReady.value, burden: burdenOfGranted(m, grants.granted.value) }, { nextRoll: true });
}

const selectedCompanion = computed(() => {
  const cid = selectedCombatant.value?.companion_id;
  if (!cid) return null;
  return companions.value?.find((c) => c.id === cid) ?? null;
});

// The mode and the last roll belong to what was on show (a creature or a trap) and to the turn: a pinned card must not keep
// Advantage into the next turn. Whether rolls are hidden is the DM's for the fight and is left alone.
watch(
  () => `${selectedCombatant.value?.instance_id}:${selectedTrapId}:${store.round}:${store.activeIndex}`,
  () => {
    rollMode.value = "normal";
    lastCheck.value = null;
  },
);

// ── Turn section, remove ─────────────────────────────────────────────────────

const isActive = computed(
  () => store.started && !!selectedCombatant.value && store.activeCombatant?.instance_id === selectedCombatant.value.instance_id,
);

const { confirm } = useConfirm();
async function removeFromFight() {
  const c = selectedCombatant.value;
  if (!c) return;
  const ok = await confirm(`Remove ${c.name} from this fight? It is not counted as defeated and leaves no loot.`, {
    title: "Remove from the fight",
    confirmLabel: "Remove",
  });
  if (ok) store.removeCombatant(c.instance_id);
}

// ── Head ──────────────────────────────────────────────────────────────────────

const classLabels = useMemberClassLabels(() => partyMembers);
const descriptor = computed(() => {
  const companion = selectedCompanion.value;
  const hero = selectedMember.value;
  const line = companion
    ? COMPANION_TYPE_LABELS[companion.companion_type]
    : combatantDescriptor({
        hero: hero ? { classLabel: classLabels.labelOf(hero.id), level: hero.level } : null,
        monster: selectedMonster.value,
        isNpc: selectedNpc.value !== null,
      });
  const cr = (selectedMonster.value ?? selectedNpc.value)?.stat_block?.challenge_rating;
  return [line, cr ? `CR ${cr}` : ""].filter(Boolean).join(", ");
});

</script>

<style scoped>
@reference "@/assets/main.css";

/* ── Detail panel ─────────────────────────────────────────────────────────── */

.detail-panel {
  @apply w-full bg-card flex flex-col overflow-hidden;
}

/* The one scroller under the head; its children keep their height and the body scrolls past them. */
.detail-body {
  @apply flex min-h-0 flex-1 flex-col overflow-y-auto;
}
.detail-body > * {
  flex-shrink: 0;
}

/* The empty state sits in the body and does not scroll on its own. */
.detail-scroll {
  @apply p-3 flex flex-col gap-2;
}

.detail-empty {
  @apply text-body text-muted-foreground italic text-center py-8;
}

</style>
