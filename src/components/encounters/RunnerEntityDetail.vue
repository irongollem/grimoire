<template>
  <div v-if="selectedCombatant || selectedTrap" class="detail-panel">
    <div v-if="!selectedCombatant && selectedTrap" class="detail-header">
      <span class="detail-name">{{ selectedTrap.name }}</span>
      <button class="detail-close" @click="emit('close')">×</button>
    </div>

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
    />

    <RunnerVitalsLine
      :combatant="selectedCombatant"
      :monsters="monsters"
      :party-members="partyMembers"
      :companions="companions"
    />

    <!-- Roll result banner -->
    <RunnerRollBanner :last-check="lastCheck" />

    <!-- Roll mode + chat mode toggles -->
    <RunnerRollModeToggle
      :roll-mode="rollMode"
      :chat-mode="chatMode"
      @update:roll-mode="rollMode = $event"
      @update:chat-mode="chatMode = $event"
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
      :chat-silent="chatMode === 'silent'"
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

    </template><!-- end v-if="selectedCombatant" -->

    <!-- Trap detail -->
    <template v-else-if="selectedTrap">
      <div class="detail-scroll">
        <span class="trap-type" :style="{ color: trapTypeColor(selectedTrap.trap_type) }">{{ selectedTrap.trap_type }}</span>
        <span v-if="selectedTrap.trigger_type" class="detail-meta"> · {{ selectedTrap.trigger_type }}</span>

        <!-- Roll result banner (reused) -->
        <RunnerRollBanner :last-check="lastCheck" />

        <div class="detail-divider" />

        <!-- DCs -->
        <div class="detail-stats">
          <div v-if="selectedTrap.detection_dc" class="detail-stat">
            <span>Detect DC</span>
            <strong>{{ selectedTrap.detection_dc }}</strong>
          </div>
          <div v-if="selectedTrap.disarm_dc" class="detail-stat">
            <span>Disarm DC</span>
            <strong>{{ selectedTrap.disarm_dc }}</strong>
          </div>
          <div v-if="selectedTrap.trap_ac" class="detail-stat">
            <span>AC</span>
            <strong>{{ selectedTrap.trap_ac }}</strong>
          </div>
          <div v-if="selectedTrap.trap_hp" class="detail-stat">
            <span>HP</span>
            <strong>{{ selectedTrap.trap_hp }}</strong>
          </div>
        </div>

        <!-- Roll buttons -->
        <div class="detail-divider" />
        <div class="detail-check-grid">
          <button
            v-if="selectedTrap.detection_dc"
            type="button"
            class="detail-check-btn"
            @click="rollTrapD20(0, 'Perception (Detection)')"
          >
            <span>Detect</span>
            <em>DC {{ selectedTrap.detection_dc }}</em>
          </button>
          <button
            v-if="selectedTrap.disarm_dc"
            type="button"
            class="detail-check-btn"
            @click="rollTrapD20(0, 'Thieves\' Tools (Disarm)')"
          >
            <span>Disarm</span>
            <em>DC {{ selectedTrap.disarm_dc }}</em>
          </button>
          <button
            v-if="selectedTrap.attack_bonus != null"
            type="button"
            class="detail-check-btn trait-atk-btn"
            @click="rollTrapD20(selectedTrap.attack_bonus!, 'Trap Attack')"
          >
            <span>Attack</span>
            <em>{{ selectedTrap.attack_bonus! >= 0 ? '+' : '' }}{{ selectedTrap.attack_bonus }}</em>
          </button>
          <button
            v-if="selectedTrap.save_dc && selectedTrap.save_type"
            type="button"
            class="detail-check-btn"
            @click="rollTrapD20(0, selectedTrap.save_type + ' Save (Trap)')"
          >
            <span>{{ selectedTrap.save_type }} Save</span>
            <em>DC {{ selectedTrap.save_dc }}</em>
          </button>
        </div>

        <!-- Damage -->
        <template v-if="selectedTrap.damage_entries?.length">
          <div class="detail-divider" />
          <p class="detail-section-label">Damage</p>
          <div class="flex flex-col gap-1 mt-1">
            <div
              v-for="(entry, i) in selectedTrap.damage_entries"
              :key="i"
              class="flex items-center gap-2"
            >
              <span class="text-heading-sm font-bold text-foreground">{{ entry.dice }}</span>
              <span v-if="entry.type" class="text-caption text-muted-foreground italic capitalize">{{ entry.type }}</span>
              <button
                v-if="hasRollableDice(entry.dice)"
                type="button"
                class="trait-roll-btn trait-dmg-btn ml-auto"
                @click="rollActionDamage(entry.dice, selectedTrap.name)"
              >🎲 {{ actionDiceLabel(entry.dice) }}</button>
            </div>
          </div>
        </template>

        <!-- Effect description -->
        <template v-if="selectedTrap.effect_description">
          <div class="detail-divider" />
          <p class="detail-section-label">Effect</p>
          <p class="detail-trait-desc text-caption text-muted-foreground leading-relaxed">
            <span v-html="renderTraitDesc(selectedTrap.effect_description)"></span>
          </p>
        </template>

        <!-- Notes -->
        <div class="detail-divider" />
        <DmNoteBox :key="selectedTrap.id" type="trap" :id="selectedTrap.id" :label="selectedTrap.name" />
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import DmNoteBox from "@/components/notes/DmNoteBox.vue";
import { ref, computed, provide, watch } from "vue";
import { RUNNER_ROLL_CONTEXT } from "@/components/encounters/runnerResolve";
import RunnerRollBanner from "@/components/encounters/RunnerRollBanner.vue";
import RunnerRollModeToggle from "@/components/encounters/RunnerRollModeToggle.vue";
import type { CheckMode, ChatMode } from "@/components/encounters/RunnerRollModeToggle.vue";
import RunnerMonsterPanel from "@/components/encounters/RunnerMonsterPanel.vue";
import RunnerNpcPanel from "@/components/encounters/RunnerNpcPanel.vue";
import RunnerCompanionPanel from "@/components/encounters/RunnerCompanionPanel.vue";
import RunnerPcPanel from "@/components/encounters/RunnerPcPanel.vue";
import RunnerPanelHead from "@/components/encounters/RunnerPanelHead.vue";
import RunnerVitalsLine from "@/components/encounters/RunnerVitalsLine.vue";
import { combatantDescriptor } from "@/lib/encounters/combatantDescriptor";
import { monsterBehind } from "@/rules/fight/madeUpCreature";
import type { PanelFollowStatus } from "@/lib/encounters/panelFollow";
import { useMemberClassLabels } from "@/composables/party/useMemberClassLabels";
import { COMPANION_TYPE_LABELS } from "@/types/companion.types";
import type { Monster } from "@/types/monster.types";
import type { PartyMember } from "@/types/party.types";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { useCompanions } from "@/composables/encounters/useCompanions";
import { TRAP_TYPE_VAR } from "@/types/trap.types";
import { useCampaignMessages } from "@/composables/campaign/useCampaignMessages";
import { useChatSendFailure } from "@/composables/campaign/chatSendErrors";
import { parseExpression } from "@/lib/dice/dice";
import { actionDiceLabel, hasRollableDice, parsedTermsToCounts, useRunnerRolls } from "@/composables/encounters/useRunnerRolls";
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
import { renderTiptapHtml } from "@/lib/tiptap/renderTiptap";

const { selectedId, selectedTrapId, monsters, partyMembers, status = null, returnTo = null, closable = true } = defineProps<{
  selectedId: string | null;
  selectedTrapId: string | null;
  monsters: Monster[];
  partyMembers: PartyMember[];
  /** Whether the panel follows the turn; null where nothing does (the phone). */
  status?: PanelFollowStatus | null;
  /** Whose turn it is, when the panel shows someone else. */
  returnTo?: string | null;
  closable?: boolean;
}>();

const emit = defineEmits<{
  close: [];
  "toggle-pin": [];
  "back-to-turn": [];
}>();

const store = useEncounterRunStore();
const { sendRoll, sendSystemMessage } = useCampaignMessages();
const { reportChatFailure } = useChatSendFailure();
const { data: companions } = useCompanions();

// ── Trap detail ───────────────────────────────────────────────────────────────

const selectedTrap = computed(() =>
  store.traps.find((t) => t.id === selectedTrapId) ?? null,
);

// ── Roll check state ──────────────────────────────────────────────────────────

const chatMode = ref<ChatMode>("public");
const rollMode = ref<CheckMode>("normal");

// Stat-block actions roll through the resolve panel, which reads the DM's mode and chat setting from here.
provide(RUNNER_ROLL_CONTEXT, { rollMode, silent: computed(() => chatMode.value === "silent") });

const { promptRoll } = usePromptedRoll();
const { lastCheck, rollD20, rollTrapD20, rollActionDamage, onPcDamageRolled } = useRunnerRolls({
  senderName: () => selectedCombatant.value?.name ?? "Encounter",
  rollMode,
  silent: () => chatMode.value === "silent",
  combatant: () => selectedCombatant.value,
  extras: selectedExtras,
});

async function postRollToChat(result: RollResult, senderName: string) {
  if (chatMode.value === "silent") return;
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
    lastCheck.value = { total, label, modifier: 0, d20: breakdown[0]?.val ?? total, isCrit: false, isFumble: false };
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
    silent: chatMode.value === "silent",
  });
  if (!r) return;
  lastCheck.value = { total: r.total, label, modifier: 0, d20: r.breakdown[0]?.val ?? r.total, isCrit: false, isFumble: false };
}

/** Announce a spell's saving throw (DC + ability) into chat so the table can roll against it. */
async function announceSpellSave(spell: SpellType, dc: number) {
  if (chatMode.value === "silent") return;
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

// The mode and the last roll belong to what was on show (a creature or a trap); the chat setting is the DM's for the fight.
watch(
  () => `${selectedCombatant.value?.instance_id}:${selectedTrapId}`,
  () => {
    rollMode.value = "normal";
    lastCheck.value = null;
  },
);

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

// ── Trap helper ───────────────────────────────────────────────────────────────

function trapTypeColor(trapType: string): string {
  return TRAP_TYPE_VAR[trapType as keyof typeof TRAP_TYPE_VAR] ?? "var(--muted-foreground)";
}

// ── Render helpers ────────────────────────────────────────────────────────────

function renderTraitDesc(desc: string): string {
  return renderTiptapHtml(desc);
}
</script>

<style scoped>
@reference "@/assets/main.css";

/* ── Detail panel ─────────────────────────────────────────────────────────── */

.detail-panel {
  @apply w-full bg-card flex flex-col overflow-hidden;
}

.detail-header {
  @apply flex items-center justify-between px-3 py-2 border-b border-border shrink-0;
}

.detail-name {
  @apply text-heading-xs font-bold text-foreground truncate;
}

.detail-close {
  @apply text-muted-foreground hover:text-foreground transition-colors text-xl leading-none shrink-0 ml-2;
}

.detail-scroll {
  @apply flex-1 overflow-y-auto p-3 flex flex-col gap-2;
}

.detail-meta {
  @apply text-caption text-muted-foreground italic capitalize;
}

.detail-divider {
  @apply border-t border-border/60 my-1;
}

.detail-stats {
  @apply grid grid-cols-2 gap-1;
}

.detail-stat {
  @apply flex flex-col bg-muted/40 rounded px-2 py-1;
}

.detail-stat span {
  @apply text-eyebrow text-muted-foreground;
}

.detail-stat strong {
  @apply text-heading-sm font-bold text-foreground;
}

.detail-check-grid {
  @apply grid grid-cols-2 gap-1;
}

.detail-check-btn {
  @apply flex items-center justify-between bg-muted/30 rounded px-2 py-1 hover:bg-primary/10 hover:border-primary/30 border border-transparent transition-colors cursor-pointer;
}

.detail-check-btn span {
  @apply text-eyebrow text-muted-foreground truncate;
}

.detail-check-btn em {
  @apply text-label-lg font-bold not-italic text-foreground shrink-0 ml-1;
}

.detail-section-label {
  @apply text-eyebrow font-bold text-muted-foreground mt-1;
}

.trait-roll-btn {
  @apply inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-label font-semibold cursor-pointer transition-colors whitespace-nowrap;
}

.trait-atk-btn {
  @apply bg-primary/15 text-primary border border-primary/30 hover:bg-primary/25;
}

.trait-dmg-btn {
  @apply bg-destructive/15 text-destructive border border-destructive/30 hover:bg-destructive/25;
}

.detail-trait-desc {
  @apply text-caption text-muted-foreground leading-relaxed;
}

.detail-empty {
  @apply text-body text-muted-foreground italic text-center py-8;
}

/* Trap type label in detail panel */
.trap-type {
  font-family: var(--font-fell, serif);
  font-size: 0.625rem;
  font-weight: 500;
}
</style>
