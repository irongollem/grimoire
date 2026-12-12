<template>
  <div class="detail-scroll">
    <RunnerPortrait :src="portrait.src" :alt="combatant.name" :focal-point="portrait.focalPoint" />
    <p class="detail-meta">
      {{ [speciesName, className].filter(Boolean).join(' · ') }}
      <span v-if="member.level"> · Level {{ member.level }}</span>
    </p>
    <div class="detail-divider" />
    <div class="detail-stats">
      <div class="detail-stat"><span>AC</span><strong>{{ acFor(member, combatant.conditions) }}</strong></div>
      <div class="detail-stat">
        <span>HP</span>
        <strong>
          <span :title="memberHp.tip">{{ memberHp.current }}/{{ memberHp.max }}</span>
          <span v-if="member.temp_hp > 0" class="text-ink-info">+{{ member.temp_hp }}</span>
        </strong>
      </div>
      <div class="detail-stat" :title="speed.tip"><span>Speed</span><strong>{{ speed.text }}</strong></div>
      <div class="detail-stat"><span>Prof</span><strong>+{{ profBonus }}</strong></div>
    </div>
    <CharacterDefenses :grants="defenseGrants" class="mt-2" />
    <!-- The runner is the DM's screen. The preview is judged by the same creature the saves are. -->
    <DmRulingControl :member="member" :creature="{ conditions: member.conditions, ...extras }" class="mt-2" />
    <div class="detail-divider" />
    <AbilityScoreTable
      :scores="scores"
      :saves="playerSaves"
      :check-bonus="abilityCheckBonus"
      @roll-ability="(key, label, mod) => emit('roll-d20', abilityCheckAsk(key, label, mod, { proficient: false }))"
      @roll-save="(key, label) => emit('roll-d20', abilitySaveAsk(key, label, saveBonus(key as SaveKey)))"
    />
    <!-- Skills -->
    <div class="detail-divider" />
    <p class="detail-section-label">Skills</p>
    <div class="detail-check-grid">
      <button
        v-for="sk in SKILLS"
        :key="sk.key"
        type="button"
        class="detail-check-btn"
        :class="{ 'check-proficient': skillProf(sk.key) !== 'none', 'check-expertise': skillProf(sk.key) === 'expertise' }"
        @click="rollSkillCheck(sk.key, sk.label)"
      >
        <span>{{ sk.label }}</span>
        <em>{{ skillBonus(sk.key) >= 0 ? '+' : '' }}{{ skillBonus(sk.key) }}</em>
      </button>
    </div>

    <!-- Feature actions. The campaign DM may write the character (party_members_player_update), so the buttons stay on. -->
    <div class="detail-divider" />
    <FeatureActionsCard :member="member" :features="features" />

    <!-- Attacks (melee + ranged + ammo) -->
    <RunnerPcAttacks
      :member="member"
      :features="features"
      :prof-bonus="profBonus"
      :ability-mod="abilityMod"
      :sender-name="combatant.name"
      :silent="chatSilent"
      @roll-d20="(ask) => emit('roll-d20', ask)"
      @roll-damage="(desc, name) => emit('roll-damage', desc, name)"
      @damage-rolled="(result) => emit('damage-rolled', result)"
    />

    <!-- Curses -->
    <RunnerPcConditions
      :curses="combatant.curses"
      @remove-curse="(curse) => store.removeCurse(combatant.instance_id, curse)"
      @add-curse="(curse) => store.addCurse(combatant.instance_id, curse)"
    />

    <!-- Wildshape -->
    <RunnerPcWildshape
      v-if="isDruid || combatant.wildshape"
      :combatant="combatant"
      :member="member"
      :monsters="monsters"
      @roll-d20="(ask) => emit('roll-d20', ask)"
      @revert-wildshape="store.revertWildshape(combatant.instance_id)"
      @enter-wildshape="handleWildshape"
    />

    <template v-if="member.notes">
      <div class="detail-divider" />
      <!-- Notes are rich text; printed as plain text they showed the stored document itself. -->
      <RichTextViewer :content="member.notes" class="detail-notes" />
    </template>

    <!-- Prepared / Known Spells -->
    <RunnerPcSpells
      v-if="preparedOrKnownSpells.length"
      :member="member"
      :spells="preparedOrKnownSpells"
      :caster-type="casterType"
      :spell-save-dc="spellSaveDc"
      :spell-attack-bonus="spellAttackBonus"
      :spellcasting-by-class="spellcastingByClass"
      :features="features"
      :sender-name="combatant.name"
      :silent="chatSilent"
      @roll-spell="(spell) => emit('roll-spell', spell)"
      @damage-rolled="(result) => emit('damage-rolled', result)"
      @roll-d20="(ask) => emit('roll-d20', ask)"
      @roll-spell-save="(spell, dc) => emit('roll-spell-save', spell, dc)"
    />
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useRunnerPcAttacks } from "@/composables/encounters/useRunnerPcAttacks";
import DmRulingControl from "@/components/party/DmRulingControl.vue";
import RunnerPortrait from "@/components/encounters/RunnerPortrait.vue";
import RichTextViewer from "@/components/common/richtext/RichTextViewer.vue";
import AbilityScoreTable from "@/components/common/statblock/AbilityScoreTable.vue";
import CharacterDefenses from "@/components/common/statblock/CharacterDefenses.vue";
import { creatureDefenses } from "@/rules/fight/creatureDefenses";
import { defenseBlockOf } from "@/rules/fight/targeting";
import FeatureActionsCard from "@/components/features/FeatureActionsCard.vue";
import type { RollResult } from "@/lib/dice/dice";
import { savingThrowShown, type SaveEntry } from "@/rules/characterChecks";
import { saveRollMode } from "@/rules/combat/savingThrow";
import RunnerPcAttacks from "@/components/encounters/RunnerPcAttacks.vue";
import RunnerPcConditions from "@/components/encounters/RunnerPcConditions.vue";
import RunnerPcWildshape from "@/components/encounters/RunnerPcWildshape.vue";
import RunnerPcSpells from "@/components/encounters/RunnerPcSpells.vue";
import type { PartyMember, SaveKey, SkillProficiencies } from "@/types/party.types";
import { SKILLS } from "@/types/party.types";
import type { RunCombatant } from "@/types/encounter.types";
import type { Monster } from "@/types/monster.types";
import type { Spell } from "@/types/spell.types";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { useSpeciesByIds } from "@/composables/rules/useSpecies";
import { useCharacterSpellsWithDetails } from "@/composables/party/useCharacterSpells";
import { useClassDefinitionsByIds } from "@/composables/rules/useClassDefinitionsByIds";
import { useJackOfAllTrades } from "@/composables/party/useJackOfAllTrades";
import { jackOfAllTradesBonus, skillCheckBonus } from "@/rules/skillCheck";
import { abilityCheckAsk, abilitySaveAsk, characterSkillAsk, memberD20Extras, wornForm, type RunnerD20Ask } from "@/composables/encounters/runnerD20";
import { useMemberGrants } from "@/composables/features/useGrantedClassFeatures";
import { combatantSpeeds } from "@/rules/fight/combatantSpeeds";
import { speedLine } from "@/rules/fight/creatureSpeed";
import { useWornGear } from "@/composables/party/useWornGear";
import { useCarryBurden } from "@/composables/party/useCarryBurden";
import { useCharacterClasses } from "@/composables/party/useCharacterClasses";
import { classLabel } from "@/lib/party/classLabel";
import { useArmorClass } from "@/composables/party/useArmorClass";
import { useHpMax } from "@/composables/party/useHpMax";
import { provideCharacterRuleset, useRuleset } from "@/composables/rules/useRuleset";
import { wildshapeStateFor } from "@/rules/wildshape";
import { useWildshapeDruid } from "@/composables/player/useWildshapeDruid";
import { useFormPortraits } from "@/composables/party/useFormPortraits";
import { useToast } from "@/composables/useToast";
import { fetchArtOverrideEntry } from "@/composables/library/useLibraryArtOverrides";
import { withLibraryArt } from "@/lib/library/monsterArtLayers";
import { pickSpellcastingStats } from "@/types/multiclass.types";
import { computeSpellcastingByClass } from "@/rules/spellcastingByClass";
import { useMemberScores } from "@/composables/party/useMemberScores";

const { combatant, member, monsters, chatSilent = false } = defineProps<{
  combatant: RunCombatant;
  member: PartyMember;
  monsters: Monster[];
  /** The runner's "don't post to chat" mode, for damage rolled from the rider panel. */
  chatSilent?: boolean;
}>();

// One feature graph for the panel: the action card and every rider picker read it.
const { features, profBonus, abilityMod } = useRunnerPcAttacks(() => member);

const portraitOf = useFormPortraits(() => [combatant.wildshape]);
const portrait = computed(() => portraitOf(combatant, combatant.wildshape));

const emit = defineEmits<{
  "roll-d20": [ask: RunnerD20Ask];
  "roll-damage": [desc: string, name: string];
  "damage-rolled": [result: RollResult];
  "roll-spell": [spell: Spell];
  "roll-spell-save": [spell: Spell, dc: number];
}>();

// ── Stores & composables ──────────────────────────────────────────────────────

// A PC built under the other edition must not read the campaign's (useRuleset.ts).
provideCharacterRuleset(() => member);

const store = useEncounterRunStore();
const { data: speciesById } = useSpeciesByIds(() => [member.species_id]);
const speciesName = computed(() => (member.species_id ? (speciesById.value.get(member.species_id)?.name ?? null) : null));
const { acFor } = useArmorClass();
// The maximum the rules give, with the conditions the combatant carries in this fight.
const { hpFor } = useHpMax();
const memberHp = computed(() => hpFor(member, combatant.conditions));
const { ruleset } = useRuleset();

const memberId = computed(() => member.id);

const { data: playerSpells } = useCharacterSpellsWithDetails(memberId);
const { data: characterClasses } = useCharacterClasses(memberId);
const className = computed(() => classLabel(characterClasses.value));
const { jack } = useJackOfAllTrades(() => member);
// The character's own definitions by id, not an edition-filtered list.
const { definitions: classDefinitions } = useClassDefinitionsByIds(characterClasses);

// The scores in effect (worn gear and held features over the stored ones): saves, skills, the spell DC and the attack all read these.
const { scoresOf } = useMemberScores();
const scores = computed(() => scoresOf(member));

const spellcastingByClass = computed(() => computeSpellcastingByClass(
  { ...scores.value, proficiency_bonus: member.proficiency_bonus },
  characterClasses.value ?? [],
  classDefinitions.value,
  ruleset.value,
));

// The primary class row decides how the sheet reads (the rows are the only source
// of class data). A classless character casts nothing.
const primaryCasting = computed(() => pickSpellcastingStats(spellcastingByClass.value, null));
const casterType = computed(() => primaryCasting.value ? primaryCasting.value.casterType : "none");

// ── Proficiency bonus ─────────────────────────────────────────────────────────


const ABILITY_KEYS = [
  { key: "str" as const, label: "STR" },
  { key: "dex" as const, label: "DEX" },
  { key: "con" as const, label: "CON" },
  { key: "int" as const, label: "INT" },
  { key: "wis" as const, label: "WIS" },
  { key: "cha" as const, label: "CHA" },
];

function saveBonus(key: SaveKey): number {
  const base = abilityMod(scores.value[key]);
  return member.saving_throw_proficiencies.includes(key) ? base + profBonus.value : base;
}

// What the rules know of the character besides its conditions, as the runner's rolls get it (`memberD20Extras`): the gear's
// effects are in it once, so the save shown here (entry + the engine's flat bonus) is the one `useRunnerRolls` rolls.
const grants = useMemberGrants(() => member);
const { wornGearFor, isReady: gearReady } = useWornGear();
const { burdenOfGranted } = useCarryBurden();
const extras = computed(() => memberD20Extras(member, grants.granted.value, wornForm(combatant, monsters), { worn: wornGearFor(member.id), ready: gearReady.value, burden: burdenOfGranted(member, grants.granted.value) }));
const playerSaves = computed<Record<string, SaveEntry>>(() => {
  const creature = { conditions: member.conditions, ...extras.value };
  return Object.fromEntries(
    ABILITY_KEYS.map((s) => {
      const entry = { bonus: saveBonus(s.key as SaveKey), proficient: member.saving_throw_proficiencies.includes(s.key as SaveKey) };
      return [s.key, { ...entry, bonus: savingThrowShown(entry, saveRollMode({ creature, ability: s.key, ruleset: ruleset.value })) }];
    }),
  );
});

// How fast the character is on the board: the sheet's walk (or the form's speeds while shaped), then its features, gear and the
// conditions it carries in this fight (`combatantSpeeds`).
const speed = computed(() => speedLine(combatantSpeeds(combatant, { monsters, npcs: [], members: [member] }, { extras: extras.value, ruleset: ruleset.value })));

// What the character resists and is immune to, as a damage roll asks it (`creatureDefenses`): its features, gear and conditions, and the
// Wild Shape form's own while shaped. The same creature the saves above are judged by.
const defenseGrants = computed(() =>
  creatureDefenses({
    block: defenseBlockOf(combatant, { monsters, npcs: [], companions: [], form: (id) => monsters.find((m) => m.id === id)?.stat_block ?? null }),
    blockLabel: "Wild Shape form",
    creature: { conditions: combatant.conditions, ...extras.value },
    ruleset: ruleset.value,
  }).grants,
);

function skillProf(key: string) {
  return member.skill_proficiencies?.[key as keyof typeof member.skill_proficiencies] ?? "none";
}

const skillSource = computed(() => ({
  ...scores.value,
  proficiency_bonus: profBonus.value,
  skill_proficiencies: member.skill_proficiencies,
}));

function skillBonus(key: keyof SkillProficiencies): number {
  return skillCheckBonus(skillSource.value, key, jack.value);
}

// Jack of All Trades on a plain check, shown on the ability table's buttons.
const abilityCheckBonus = computed(() => {
  const amount = jackOfAllTradesBonus(jack.value, profBonus.value, "ability", scores.value);
  return amount === 0 ? null : { amount, source: "Jack of All Trades" };
});

// The roll waits for the character's grants (Jack of All Trades among them) in `useRunnerRolls`, and the engine adds them there:
// the ask carries the sheet's own number, so Jack of All Trades is counted once.
function rollSkillCheck(key: keyof SkillProficiencies, label: string) {
  const ask = characterSkillAsk(skillSource.value, key, label);
  if (ask !== null) emit("roll-d20", ask);
}

// ── Spells ────────────────────────────────────────────────────────────────────

const preparedOrKnownSpells = computed(() => {
  const entries = playerSpells.value ?? [];
  return entries.filter((entry) => {
    if (entry.source_type !== "class") return true;
    const sourceCaster = pickSpellcastingStats(spellcastingByClass.value, entry.source_class_id)?.casterType
      ?? casterType.value;
    if (sourceCaster === "none") return false;
    return sourceCaster === "known" || entry.is_prepared || entry.spell.level === 0;
  });
});

const spellSaveDc = computed(() => {
  const ability = primaryCasting.value?.castingAbility;
  return 8 + profBonus.value + (ability ? abilityMod(scores.value[ability]) : 0);
});

// Spell attack bonus = proficiency + spellcasting modifier = save DC − 8.
const spellAttackBonus = computed(() => spellSaveDc.value - 8);

// ── Wildshape handler (store mutation lives here) ─────────────────────────────

const { isDruid, rules: wildShapeRules } = useWildshapeDruid(memberId, () => member);

const toast = useToast();

// One shared form's art, read when the DM picks it: the whole art map is never
// needed to shape into a single beast.
async function handleWildshape(monster: Monster) {
  let beast = monster;
  if (monster.is_shared) {
    try {
      beast = withLibraryArt(monster, (await fetchArtOverrideEntry("monster", monster.id)) ?? undefined);
    } catch (error) {
      toast.error(toast.fromError(error));
      return;
    }
  }
  const entry = wildshapeStateFor(beast, wildShapeRules.value);
  if (!entry) return;
  // The runner is DM-driven, so a spent druid can still be shaped (an override),
  // but the cost and the HP model are the edition's.
  store.enterWildshape(combatant.instance_id, entry.form, (member.wildshapes_used ?? 0) + entry.usesCost, entry.tempHp);
}
</script>

<style scoped>
@reference "@/assets/main.css";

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

.check-proficient {
  @apply border-l-2 border-l-primary/60;
}

.check-expertise {
  @apply border-l-2 border-l-tone-caution/80;
}

.detail-section-label {
  @apply text-eyebrow font-bold text-muted-foreground mt-1;
}

.detail-notes {
  @apply text-caption text-muted-foreground italic;
}
</style>
