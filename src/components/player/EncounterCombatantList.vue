<template>
  <div class="rounded-lg border border-border bg-card overflow-hidden">
    <template v-for="combatant in visibleCombatants" :key="combatant.instance_id">
      <!-- Unseen slot -->
      <div
        v-if="combatant.reveal_state === 'unseen' && combatant.type === 'monster'"
        class="player-row opacity-50"
        data-combatant-type="monster"
      >
        <div class="portrait-cell">
          <div class="portrait-inner">
            <div class="portrait-initials" style="background: rgba(100, 100, 100, 0.3); color: #888">?</div>
          </div>
        </div>
        <div class="row-content">
          <div class="shrink-0 w-8 text-center self-center">
            <span class="text-heading-sm font-bold text-muted-foreground">{{ combatant.initiative ?? "—" }}</span>
          </div>
          <div class="flex-1 min-w-0 self-center">
            <div class="flex items-center gap-2 overflow-hidden">
              <span class="combatant-name text-heading-xs font-semibold text-muted-foreground italic truncate">???</span>
              <span class="pc-npc-badge shrink-0 text-eyebrow px-1.5 py-0.5 rounded font-bold bg-muted text-muted-foreground">Unknown</span>
            </div>
          </div>
        </div>
      </div>

      <!-- Normal row -->
      <div
        v-else
        class="player-row cursor-pointer"
        :data-combatant-type="combatant.type"
        :class="isActive(combatant) ? 'bg-primary/8 ring-1 ring-inset ring-primary/20' : 'hover:bg-muted/20'"
        @click="$emit('combatant-click', combatant)"
      >
        <div v-if="!lowArt" class="portrait-cell">
          <div class="portrait-inner" :class="isActive(combatant) ? 'portrait-active' : ''">
            <FocalImage
              :src="portraitOf(combatant).src"
              :placeholder="placeholderUrl(placeholderKind(combatant, portraitOf(combatant)))"
              :alt="portraitOf(combatant).alt"
              :focal-point="portraitOf(combatant).focalPoint"
              format="square"
              record
            />
          </div>
        </div>

        <div class="row-content" :class="lowArt && 'pl-3'">
          <div class="shrink-0 w-8 text-center self-center">
            <span
              class="text-heading-sm font-bold"
              :class="isActive(combatant) ? 'text-primary' : 'text-muted-foreground'"
            >{{ combatant.initiative ?? "—" }}</span>
          </div>

          <div class="flex-1 min-w-0 self-center">
            <!-- The name is never squeezed: the chips wrap under it, and a long name takes a second line. -->
            <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span class="combatant-name text-heading-xs font-semibold text-foreground min-w-0 max-w-full wrap-break-word">{{ combatant.name }}</span>
              <span
                class="pc-npc-badge shrink-0 text-label px-1.5 py-0.5 rounded font-bold"
                :class="combatant.type === 'player' ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'"
              >{{ combatantKindLabel(combatant) }}</span>
              <span
                v-for="cond in combatant.conditions"
                :key="cond.name"
                class="shrink-0 text-label px-1.5 py-0.5 rounded bg-tone-caution/15 text-ink-caution"
                :title="describeConditionEnd(cond, nameOf) ?? undefined"
              >{{ cond.name }}</span>
              <span
                v-for="fx in fightEffectChips(combatant, isOwnCombatant(combatant))"
                :key="fx.id"
                class="shrink-0 text-label px-1.5 py-0.5 rounded bg-tone-caution/15 text-ink-caution"
                data-testid="fight-effect-chip"
              >{{ fx.label }}</span>
            </div>
            <div
              v-if="healthVis === 'strategic' || (healthVis === 'immersive' && combatant.type === 'player')"
              class="mt-1.5 h-1.5 w-full rounded-full bg-muted overflow-hidden"
            >
              <div
                class="h-full rounded-full transition-all duration-300"
                :class="hpBarColor(combatant)"
                :style="{ width: `${Math.max(0, Math.min(100, (displayHp(combatant) / displayMaxHp(combatant)) * 100))}%` }"
              />
            </div>
          </div>

          <div class="shrink-0 text-right self-center pr-3">
            <template v-if="healthVis === 'strategic'">
              <template v-if="combatant.type === 'player'">
                <span class="text-heading-sm font-bold" :class="hpColor(combatant)">{{ displayHp(combatant) }}</span>
                <span class="text-caption text-muted-foreground">/{{ displayMaxHp(combatant) }}</span>
                <span v-if="displayTempHp(combatant) > 0" class="text-caption text-ink-info ml-1">+{{ displayTempHp(combatant) }}</span>
              </template>
              <template v-else>
                <span class="text-caption text-muted-foreground italic">{{ hpLabel(combatant) }}</span>
              </template>
            </template>
            <template v-else-if="healthVis === 'immersive' && combatant.type !== 'player'">
              <span class="text-caption text-muted-foreground italic">{{ hpLabel(combatant) }}</span>
            </template>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { useCombatantHpMax } from "@/composables/party/useHpMax";
import FocalImage from "@/components/common/media/FocalImage.vue";
import { useLowArt } from "@/composables/useLowArt";
import type { RunCombatant, HealthVisibility } from "@/types/encounter.types";
import type { PartyMember } from "@/types/party.types";
import { displayTempHp as calcDisplayTempHp } from "@/rules/hitPoints";
import { placeholderUrl } from "@/lib/placeholderFocalPoints";
import { useFormPortraits } from "@/composables/party/useFormPortraits";
import { placeholderKind } from "@/lib/wildshapePortrait";
import { describeConditionEnd, type NameOf } from "@/rules/conditionLabels";
import { combatantKindLabel } from "@/lib/encounters/combatantKind";
import { healthWord } from "@/lib/encounters/healthWord";
import { fightEffectChips } from "@/components/player/fightEffectChips";
import { useAuthStore } from "@/stores/auth";

const { lowArt } = useLowArt();

const {
  visibleCombatants,
  activeInstanceId,
  healthVis,
  partyMap,
} = defineProps<{
  visibleCombatants: RunCombatant[];
  /** instance_id of the currently active combatant, or null when nobody is acting */
  activeInstanceId: string | null;
  healthVis: HealthVisibility;
  partyMap: Map<string, PartyMember>;
}>();

const auth = useAuthStore();
/** The viewer's own character: an effect with no readable name still tells them something is on them. */
const isOwnCombatant = (c: RunCombatant): boolean => c.party_member_id !== undefined && c.party_member_id === auth.linkedPartyMemberId;

/** A source that is hidden from this viewer is absent from the list, so it stays unnamed. */
const nameOf: NameOf = (id) => visibleCombatants.find((c) => c.instance_id === id)?.name ?? null;

defineEmits<{ "combatant-click": [combatant: RunCombatant] }>();

function isActive(combatant: RunCombatant): boolean {
  return combatant.instance_id === activeInstanceId;
}

// A player's form is read from their party row, which their own sheet writes
// directly; everyone else's from the live state.
function formOf(c: RunCombatant) {
  return c.type === "player" ? partyMap.get(c.party_member_id ?? "")?.wildshape_state : c.wildshape;
}
const formPortraitOf = useFormPortraits(() => visibleCombatants.map(formOf));
function portraitOf(c: RunCombatant) {
  return formPortraitOf(c, formOf(c));
}

// HP helpers
// A character's maximum is what the rules make of the stored number; any other combatant's is the one it was seeded with, with its conditions.
const { maxOf, hpOf } = useCombatantHpMax();
function displayHp(c: RunCombatant): number {
  if (c.type === "player") {
    const m = partyMap.get(c.party_member_id ?? "");
    if (m) return m.wildshape_state?.beast_hp ?? hpOf({ hp: m.current_hp, max_hp: c.max_hp, conditions: c.conditions }).hp;
  }
  return c.wildshape?.beast_hp ?? c.hp;
}
function displayMaxHp(c: RunCombatant): number {
  if (c.type === "player") {
    const m = partyMap.get(c.party_member_id ?? "");
    if (m) return m.wildshape_state?.beast_max_hp ?? maxOf(c);
  }
  return c.wildshape?.beast_max_hp ?? maxOf(c);
}
// Temp HP applies in beast form too (it absorbs damage before the beast's HP),
// so it is not zeroed while wildshaped.
function displayTempHp(c: RunCombatant): number {
  return calcDisplayTempHp(c, partyMap);
}
function hpColor(c: RunCombatant) {
  const pct = displayHp(c) / displayMaxHp(c);
  if (pct <= 0) return "text-muted-foreground";
  if (pct <= 0.25) return "text-destructive";
  if (pct <= 0.5) return "text-ink-caution";
  return "text-ink-success";
}
function hpBarColor(c: RunCombatant) {
  const pct = displayHp(c) / displayMaxHp(c);
  if (pct <= 0) return "bg-muted-foreground/30";
  if (pct <= 0.25) return "bg-tone-danger";
  if (pct <= 0.5) return "bg-tone-caution";
  return "bg-tone-success";
}
function hpLabel(c: RunCombatant): string {
  return healthWord(displayHp(c), displayMaxHp(c));
}
</script>

<style scoped>
@reference "@/assets/main.css";

.player-row {
  display: flex;
  align-items: stretch;
  gap: 0.75rem;
  border-bottom: 1px solid theme(colors.border / 100%);
  transition: background-color 0.15s;
  min-height: 3rem;
}
.player-row:last-child {
  border-bottom: none;
}

.row-content {
  display: flex;
  flex: 1;
  min-width: 0;
  align-items: stretch;
  gap: 0.75rem;
  padding-top: 0.75rem;
  padding-bottom: 0.75rem;
}

.portrait-cell {
  flex-shrink: 0;
  width: 2.5rem;
  align-self: stretch;
  overflow: hidden;
  display: flex;
}

.portrait-inner {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
}

.portrait-active {
  box-shadow: inset 0 0 0 2px #c9a84c;
}

.portrait-initials {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--font-cinzel, serif);
  font-size: 0.6875rem;
  font-weight: 700;
}

/* ── Compact mode: panel narrower than 200px ─────────────────────────────── */
@container (max-width: 200px) {
  .portrait-cell {
    display: none;
  }

  .player-row {
    min-height: 2rem;
  }

  .row-content {
    padding-top: 0.375rem;
    padding-bottom: 0.375rem;
    gap: 0.375rem;
  }

  .pc-npc-badge {
    display: none;
  }

  /* Color names by type instead of showing the badge */
  .player-row[data-combatant-type="player"] .combatant-name {
    color: #818cf8; /* indigo / primary */
  }
  .player-row[data-combatant-type="monster"] .combatant-name,
  .player-row[data-combatant-type="npc"] .combatant-name {
    color: #b45309; /* amber */
  }
}
</style>
