<template>
  <div class="detail-divider" />

  <!-- Active wildshape banner -->
  <template v-if="combatant.wildshape">
    <div class="wildshape-banner">
      <span class="wildshape-banner-label">🐺 {{ combatant.wildshape.beast_name }}</span>
      <div class="flex items-center gap-1.5">
        <button
          v-if="isDruid"
          ref="triggerRef"
          type="button"
          class="wildshape-revert-btn"
          @click="showWildshapePicker = !showWildshapePicker"
        >{{ showWildshapePicker ? 'Cancel' : 'Change' }}</button>
        <button
          type="button"
          class="wildshape-revert-btn"
          @click="emit('revert-wildshape')"
        >Revert</button>
      </div>
    </div>
    <template v-if="wildshapeMonster">
      <p class="detail-meta mt-1">{{ wildshapeMonster.size }} {{ wildshapeMonster.monster_type }}</p>
      <div class="detail-stats mt-2">
        <div class="detail-stat"><span>AC</span><strong>{{ combatant.wildshape!.beast_ac }}</strong></div>
        <div class="detail-stat"><span>HP</span><strong>{{ formHpLabel }}</strong></div>
        <div class="detail-stat"><span>Speed</span><strong>{{ wildshapeMonster.stat_block?.speed }}</strong></div>
      </div>
      <div class="detail-divider" />
      <AbilityScoreTable
        :scores="wildshapeScores"
        :saves="shownSaves"
        :check-extras="abilityExtras"
        @roll-ability="(key, label, mod) => emit('roll-d20', abilityCheckAsk(key, label, mod, { proficient: false }))"
        @roll-save="(key, label) => emit('roll-d20', abilitySaveAsk(key, label, wildshapeSaves[key].bonus))"
      />
      <RunnerActionList :combatant="combatant" :sections="wildshapeActionSections" />
    </template>
  </template>

  <!-- Wildshape picker (Druid not wildshaped OR "Change" clicked) -->
  <template v-if="isDruid && !combatant.wildshape">
    <div class="flex items-center justify-between">
      <p class="detail-section-label">Wildshape</p>
      <div class="flex items-center gap-1.5">
        <span class="text-caption-sm text-muted-foreground">Max CR {{ wildshapeCrDisplay }}</span>
        <span v-if="hasCircleForms" class="text-label px-1 py-0.5 rounded border border-primary/40 text-primary bg-primary/10">Circle Forms</span>
        <button
          ref="triggerRef"
          type="button"
          class="text-label px-2 py-1 rounded border border-border hover:border-primary hover:text-primary transition-colors"
          @click="showWildshapePicker = !showWildshapePicker"
        >{{ showWildshapePicker ? 'Cancel' : '🐺 Choose Form' }}</button>
      </div>
    </div>
  </template>

  <!-- Form picker — teleported to <body> so the detail panel's overflow can't clip it (#503) -->
  <Teleport to="body">
    <div
      v-if="showWildshapePicker && isDruid"
      ref="floatingRef"
      :style="floatingStyle"
      data-slip class="wildshape-popover"
    >
      <!-- Available forms — click to transform -->
      <div v-if="wildshapeForms.length" class="wildshape-picker-list">
        <button
          v-for="m in wildshapeForms"
          :key="m.id"
          type="button"
          class="wildshape-pick-row"
          @click="chooseForm(m)"
        >
          <span class="pick-name">{{ m.name }}</span>
          <span class="pick-cr">CR {{ m.stat_block?.challenge_rating }}</span>
          <span v-if="costOf(m.id) > 1" class="pick-cr">{{ costOf(m.id) }} uses</span>
          <span class="pick-ac">AC {{ m.stat_block?.armor_class }}</span>
          <span class="pick-speed">{{ m.stat_block?.speed }}</span>
        </button>
      </div>

      <!-- Empty states -->
      <p v-else-if="pinnableForms.length" class="text-caption text-muted-foreground italic px-1 py-2">
        No forms unlocked yet. Pin an eligible beast below to make it available.
      </p>
      <p v-else class="text-caption text-muted-foreground italic px-1 py-2">
        No eligible beast forms at this level.
      </p>

      <!-- Pin more forms — DM curates which eligible beasts this druid can assume -->
      <template v-if="pinnableForms.length">
        <button
          type="button"
          class="wildshape-pin-toggle"
          @click="showPinList = !showPinList"
        >{{ showPinList ? 'Hide eligible beasts' : `📌 Pin a form (${pinnableForms.length} eligible)` }}</button>
        <div v-if="showPinList" class="wildshape-picker-list">
          <button
            v-for="m in pinnableForms"
            :key="m.id"
            type="button"
            class="wildshape-pick-row"
            title="Pin this form so the druid can assume it"
            @click="pinForm(m)"
          >
            <span class="pick-pin">＋</span>
            <span class="pick-name">{{ m.name }}</span>
            <span class="pick-cr">CR {{ m.stat_block?.challenge_rating }}</span>
            <span class="pick-ac">AC {{ m.stat_block?.armor_class }}</span>
          </button>
        </div>
      </template>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { ref, computed } from "vue";
import AbilityScoreTable from "@/components/common/statblock/AbilityScoreTable.vue";
import { abilityCheckExtras, savingThrowShown, type SaveEntry } from "@/rules/characterChecks";
import { useMemberGrants } from "@/composables/features/useGrantedClassFeatures";
import { useWornGear } from "@/composables/party/useWornGear";
import { useRuleset } from "@/composables/rules/useRuleset";
import RunnerActionList from "@/components/encounters/RunnerActionList.vue";
import { listedSaveBonus, saveBonusFromStatBlock, saveRollMode } from "@/rules/combat/savingThrow";
import type { PartyMember, SaveKey } from "@/types/party.types";
import type { RunCombatant } from "@/types/encounter.types";
import type { Monster } from "@/types/monster.types";
import { useCombatantHpMax } from "@/composables/party/useHpMax";
import { useDiscoveredKeys } from "@/composables/encounters/useDiscoveredMonsters";
import { useDmPinnedForms, useTogglePinnedForm } from "@/composables/player/usePinnedForms";
import { availableWildShapeForms, knownFormIds, wildShapeFormCost } from "@/rules/wildshape";
import { useWildshapeDruid } from "@/composables/player/useWildshapeDruid";
import { useAnchoredPopover } from "@/composables/useAnchoredPopover";
import { abilityCheckAsk, abilitySaveAsk, memberD20Extras, type RunnerD20Ask } from "@/composables/encounters/runnerD20";

const { combatant, member, monsters } = defineProps<{
  combatant: RunCombatant;
  member: PartyMember;
  monsters: Monster[];
}>();

const emit = defineEmits<{
  "roll-d20": [ask: RunnerD20Ask];
  "revert-wildshape": [];
  "enter-wildshape": [monster: Monster];
}>();

// ── Composables ───────────────────────────────────────────────────────────────

const discoveredKeys = useDiscoveredKeys();
const { hpOf } = useCombatantHpMax();
const memberId = computed(() => member.id);
const { data: pinnedForms } = useDmPinnedForms(memberId);
const { mutate: togglePinnedForm } = useTogglePinnedForm();
// ── Class helpers ─────────────────────────────────────────────────────────────

const {
  isDruid,
  hasCircleForms,
  rules,
  maxCrDisplay: wildshapeCrDisplay,
} = useWildshapeDruid(memberId, () => member);

// ── Wildshape eligibility ─────────────────────────────────────────────────────

const pinnedKeys = computed<Set<string>>(() =>
  new Set((pinnedForms.value ?? []).map((p) => p.monster_id ?? p.library_monster_id ?? "").filter(Boolean)),
);

/** Forms the druid can take now: discovered (2014) or known (2024), plus DM pins. Sorted by CR. */
const availableForms = computed(() => {
  if (!isDruid.value) return [];
  return availableWildShapeForms({
    monsters,
    rules: rules.value,
    discoveredIds: discoveredKeys.value,
    pinnedIds: pinnedKeys.value,
    knownIds: new Set(knownFormIds(member.class_choices)),
  });
});
const wildshapeForms = computed<Monster[]>(() => availableForms.value.map((f) => f.monster));
const costOf = (id: string) => availableForms.value.find((f) => f.monster.id === id)?.usesCost ?? 1;

/** Legal forms not yet available — the DM can pin these to unlock them here. */
const pinnableForms = computed<Monster[]>(() => {
  if (!isDruid.value) return [];
  const available = new Set(availableForms.value.map((f) => f.monster.id));
  return monsters.filter((m) => !available.has(m.id) && wildShapeFormCost(m, rules.value) !== null);
});

const showPinList = ref(false);
const showWildshapePicker = ref(false);

// The picker is teleported to <body> as a floating popover anchored to the toggle
// button, so it can't be clipped by the detail panel's `overflow: hidden` (#503).
const triggerRef = ref<HTMLElement | null>(null);
const { floatingRef, floatingStyle } = useAnchoredPopover(
  triggerRef,
  showWildshapePicker,
  () => { showWildshapePicker.value = false; },
);

function pinForm(monster: Monster) {
  togglePinnedForm({ monster, partyMemberId: member.id, existing: undefined });
}

function chooseForm(monster: Monster) {
  emit("enter-wildshape", monster);
  showWildshapePicker.value = false;
}

// ── Active wildshape stats ────────────────────────────────────────────────────

const wildshapeMonster = computed<Monster | null>(() => {
  const ws = combatant.wildshape;
  if (!ws) return null;
  return monsters.find((m) => m.id === ws.monster_id) ?? null;
});

/** 2014 forms have their own pool; a 2024 form is the character's own HP (and temp HP). */
const formHpLabel = computed(() => {
  const ws = combatant.wildshape;
  if (ws && ws.beast_hp !== null && ws.beast_max_hp !== null) return `${ws.beast_hp}/${ws.beast_max_hp}`;
  const temp = combatant.temp_hp ?? 0;
  const { hp, max } = hpOf(combatant);
  return `${hp}/${max}${temp > 0 ? ` +${temp} temp` : ""}`;
});

const ABILITY_KEYS = [
  { key: "str" as const, label: "STR" },
  { key: "dex" as const, label: "DEX" },
  { key: "con" as const, label: "CON" },
  { key: "int" as const, label: "INT" },
  { key: "wis" as const, label: "WIS" },
  { key: "cha" as const, label: "CHA" },
];

function abilityMod(score: number): number {
  return Math.floor((score - 10) / 2);
}

const wildshapeScores = computed(() => {
  const sb = wildshapeMonster.value?.stat_block;
  return {
    str: sb?.str ?? 10, dex: sb?.dex ?? 10, con: sb?.con ?? 10,
    int: sb?.int ?? 10, wis: sb?.wis ?? 10, cha: sb?.cha ?? 10,
  };
});

const wildshapeSaves = computed<Record<string, SaveEntry>>(() => {
  const sb = wildshapeMonster.value?.stat_block;
  return Object.fromEntries(
    ABILITY_KEYS.map((s) => {
      const base = abilityMod(sb?.[s.key] ?? 10);
      const bonus = sb ? saveBonusFromStatBlock(sb, s.key) : base;
      // Proficient means the stat block prints this save, whatever its number.
      return [s.key, { bonus, proficient: sb ? listedSaveBonus(sb, s.key) !== null : false }];
    }),
  );
});

// A form keeps the character's class features and custom rules (PHB 2014 / SRD 5.2 "Wild Shape") and wears nothing, so the
// engine judges the form's saves and plain checks as that creature: the same one the runner's rolls are made for.
const grants = useMemberGrants(() => member);
const { wornGearFor, isReady: gearReady } = useWornGear();
const { ruleset } = useRuleset();
const creature = computed(() => ({
  conditions: member.conditions,
  ...memberD20Extras(member, grants.granted.value, wildshapeScores.value, { worn: wornGearFor(member.id), ready: gearReady.value }),
  abilityScores: wildshapeScores.value,
}));
const abilityExtras = computed(() => abilityCheckExtras(ruleset.value, creature.value));
// What the table shows: the stat block's save with what the engine adds. The roll is handed `wildshapeSaves`, the number before it.
const shownSaves = computed<Record<string, SaveEntry>>(() => Object.fromEntries(
  Object.entries(wildshapeSaves.value).map(([key, entry]) => [key, { ...entry, bonus: savingThrowShown(entry, saveRollMode({ creature: creature.value, ability: key as SaveKey, ruleset: ruleset.value })) }]),
));

const wildshapeActionSections = computed(() => {
  const sb = wildshapeMonster.value?.stat_block;
  if (!sb) return [];
  return [
    { label: "Special Abilities", list: "special_abilities" as const, entries: sb.special_abilities },
    { label: "Actions", list: "actions" as const, entries: sb.actions },
    { label: "Bonus Actions", list: "bonus_actions" as const, entries: sb.bonus_actions },
    { label: "Reactions", list: "reactions" as const, entries: sb.reactions },
    { label: "Legendary Actions", list: "legendary_actions" as const, entries: sb.legendary_actions },
  ];
});
</script>

<style scoped>
@reference "@/assets/main.css";

.detail-divider {
  @apply border-t border-border/60 my-1;
}

.detail-meta {
  @apply text-caption text-muted-foreground italic capitalize;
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

.detail-section-label {
  @apply text-eyebrow font-bold text-muted-foreground mt-1;
}

.wildshape-banner {
  @apply flex items-center justify-between gap-2 rounded-md bg-tone-caution/10 border border-tone-caution/30 px-3 py-2;
}

.wildshape-banner-label {
  @apply text-label-lg font-semibold text-ink-caution;
}

.wildshape-revert-btn {
  @apply text-label px-2 py-1 rounded border border-tone-caution/40 text-ink-caution hover:bg-tone-caution/10 transition-colors shrink-0;
}

.wildshape-popover {
  /* position: fixed + top/left come from useAnchoredPopover; this is the chrome */
  @apply z-50 w-64 max-w-[calc(100vw-1rem)] max-h-[80vh] overflow-y-auto flex flex-col gap-1 rounded-lg border border-border bg-popover p-2 shadow-lg;
}

.wildshape-picker-list {
  @apply flex flex-col gap-0.5 max-h-52 overflow-y-auto rounded border border-border;
}

.wildshape-pick-row {
  @apply flex items-center gap-2 px-2 py-1.5 text-left hover:bg-muted/60 transition-colors cursor-pointer;
}

.wildshape-pin-toggle {
  @apply w-full text-label px-2 py-1.5 mt-0.5 rounded border border-dashed border-border text-muted-foreground hover:border-primary hover:text-primary transition-colors;
}

.pick-pin {
  @apply text-heading-sm text-muted-foreground shrink-0 w-3 text-center;
}

.pick-name {
  @apply text-caption text-foreground flex-1 truncate;
}

.pick-cr {
  @apply text-label text-muted-foreground shrink-0;
}

.pick-ac {
  @apply text-label text-muted-foreground shrink-0;
}

.pick-speed {
  @apply text-caption-sm text-muted-foreground shrink-0 truncate max-w-24 hidden sm:block;
}
</style>
