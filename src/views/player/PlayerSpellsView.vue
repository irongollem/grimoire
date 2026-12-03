<template>
  <div class="space-y-4 pb-8">
    <PickerCharacterNotFound v-if="notFound" />
    <template v-else>
    <RulesetReviewBanner
      v-if="rulesetReviewClasses.length"
      link-to="/codex/classes"
      link-label="Compare classes"
      ack-label="Keep current choices"
      :acknowledging="acknowledgingRulesetReview"
      @acknowledge="acknowledgeRulesetReview"
    >
      This character was converted to the {{ rulesetRules(ruleset) }}. Review {{ rulesetReviewClasses.map(entry => entry.label).join(", ") }} before changing its spells.
    </RulesetReviewBanner>
    <RulesetReviewBanner
      v-if="rulesetReviewSpells.length"
      link-to="/spells"
      link-label="Compare spells"
      ack-label="Keep current versions"
      :acknowledging="acknowledgingSpellRulesetReview"
      @acknowledge="acknowledgeSpellRulesetReview"
    >
      No safe {{ ruleset }} counterpart was found for {{ rulesetReviewSpells.map(entry => entry.spell.name).join(", ") }}.
      Review the spell text before play.
    </RulesetReviewBanner>
    <div v-if="legacySpells.length" class="rounded-lg border border-tone-caution/35 bg-tone-caution/10 p-4 space-y-2">
      <p class="text-label-lg font-bold text-ink-caution">Review legacy spell sources</p>
      <p class="text-body text-muted-foreground">These spells predate multiclass source tracking. Assign each one before changing its preparation.</p>
      <div v-for="entry in legacySpells" :key="entry.id" class="flex items-center gap-3">
        <span class="text-body flex-1">{{ entry.spell.name }}</span>
        <AppSelect
          :model-value="''"
          size="sm"
          weight="normal"
          :disabled="isAssigningSource"
          @update:model-value="(v) => assignLegacySource(entry.id, v)"
        >
          <option value="">Choose source class…</option>
          <option v-for="choice in sourceChoicesFor(entry.spell)" :key="choice.id" :value="choice.id">{{ choice.class_name }}</option>
        </AppSelect>
      </div>
    </div>
    <p v-if="missingCastingAbility" class="text-caption text-muted-foreground" data-testid="missing-casting-ability">
      Set this class's casting ability to see its spell save DC and attack bonus.
    </p>
    <!-- Tab switcher -->
    <div class="flex gap-1 w-fit">
      <AppButton
        v-for="tab in tabs"
        :key="tab.id"
        variant="subtle"
        size="sm"
        :active="activeTab === tab.id"
        @click="selectTab(tab.id)"
      >
        {{ tab.label }}
        <span
          v-if="tab.count != null && (tab.count > 0 || tab.max != null)"
          class="ml-1.5 px-1.5 py-0.5 rounded-full text-2xs"
          :class="[
            activeTab === tab.id ? 'bg-primary/20 text-primary' : 'bg-muted text-muted-foreground',
            tab.max != null && tab.count > tab.max ? 'bg-destructive/20! text-destructive!' : ''
          ]"
        >{{ tab.count }}{{ tab.max != null ? ` / ${tab.max}` : '' }}{{ tab.cantrips != null ? ` + ${tab.cantrips}${tab.maxCantrips != null ? `/${tab.maxCantrips}` : ''}C` : '' }}</span>
      </AppButton>
    </div>

    <!-- Prepared tab -->
    <PlayerMySpells
      v-if="activeTab === 'prepared'"
      :party-member-id="resolvedMemberId"
      :features="features"
      :caster-type="casterType"
      :member-class="memberClass"
      :member-name="memberName"
      :spell-slots="effectiveSpellSlots"
      :spell-attack-bonus="spellAttackBonus"
      :spell-save-dc="spellSaveDc"
      :spellcasting-by-class="spellcastingByClass"
      :max-prepared="maxPrepared"
      :member-level="memberLevel"
      :sorcery-class-id="sorceryClassId"
      :sorcery-level="sorceryLevel"
      view-mode="prepared"
    />

    <!-- Spellbook / Known tab -->
    <PlayerMySpells
      v-else-if="activeTab === 'spellbook'"
      :party-member-id="resolvedMemberId"
      :features="features"
      :caster-type="casterType"
      :member-class="memberClass"
      :member-name="memberName"
      :spell-slots="effectiveSpellSlots"
      :spell-attack-bonus="spellAttackBonus"
      :spell-save-dc="spellSaveDc"
      :spellcasting-by-class="spellcastingByClass"
      :max-prepared="maxPrepared"
      :sorcery-class-id="sorceryClassId"
      :sorcery-level="sorceryLevel"
      view-mode="spellbook"
    />

    <!-- Innate tab -->
    <template v-else-if="activeTab === 'innate'">
      <div class="flex justify-end mb-2">
        <AppButton
          variant="tinted"
          tone="arcane"
          size="sm"
          :icon="IconGenerate"
          label="Add Innate Spell"
          @click="addInnateOpen = true"
        />
      </div>
      <PlayerInnateSpells
        :party-member-id="resolvedMemberId"
        :features="features"
        :member-name="memberName"
        :spell-attack-bonus="spellAttackBonus"
        :spell-save-dc="spellSaveDc"
      />
      <AddInnateSpellDialog
        :open="addInnateOpen"
        :party-member-id="resolvedMemberId"
        @close="addInnateOpen = false"
      />
    </template>

    <!-- All Spells browse tab -->
    <template v-else-if="activeTab === 'browse'">
      <div class="flex flex-wrap items-center gap-2">
        <!-- IconSearch -->
        <div class="relative flex-1 min-w-48">
          <IconSearch class="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <AppInput
            v-model="playerUi.playerSpellsSearch"
            tone="card"
            size="body"
            placeholder="Search by name…"
            class="pl-8"
          />
        </div>
        <!-- Level -->
        <SegmentedControl
          :model-value="playerUi.playerSpellsLevelFilter"
          :options="LEVEL_FILTERS"
          @update:model-value="setLevelFilter"
        />
        <!-- School -->
        <AppSelect v-model="playerUi.playerSpellsSchoolFilter">
          <option value="">All Schools</option>
          <option v-for="s in SPELL_SCHOOLS" :key="s" :value="s" class="capitalize">{{ s }}</option>
        </AppSelect>
        <!-- Class -->
        <AppSelect v-model="playerUi.playerSpellsClassFilter">
          <option v-for="c in availableSpellClasses" :key="c" :value="c">{{ c }}</option>
        </AppSelect>
        <AppButton
          v-if="playerUi.playerSpellsHasActiveFilters"
          variant="subtle"
          size="sm"
          label="Clear"
          class="shrink-0"
          @click="playerUi.resetPlayerSpellsFilters()"
        />
      </div>

      <SpellList
        :search="search"
        :level-filter="playerUi.playerSpellsLevelFilter"
        :school-filter="playerUi.playerSpellsSchoolFilter"
        :class-filter="browseListName"
        :extra-ids="browseExpandedIds"
        :source-filter="'all'"
        :player-member-id="resolvedMemberId ?? undefined"
        :caster-type="browseCasterType"
        :known-spell-ids="browseKnownSpellIds"
        :granted-spell-ids="grantedSpellIds"
        :prepared-spell-ids="browsePreparedSpellIds"
        :source-class-id="browseSourceClassId"
        :source-class-level="browseClassEntry?.levels ?? memberLevel"
        :known-cantrip-count="browseKnownCantripCount"
        :prepared-spell-count="browsePreparedSpellCount"
        :official-rules-policy="!!browsePolicy"
        @spell-click="openSpell($event.id)"
      />
    </template>
    </template>
  </div>

  <PlayerSpellModal :spell="selectedSpell" @close="selectedSpell = null" />
</template>

<script setup lang="ts">
import PickerCharacterNotFound from "@/components/player/PickerCharacterNotFound.vue";
import { ref, computed, watch } from "vue";
import { useRoute } from "vue-router";
import { useQueryClient } from "@tanstack/vue-query";
import { refDebounced } from "@vueuse/core";
import { IconGenerate, IconSearch } from '@/lib/icons';
import { usePlayerUiStore } from "@/stores/ui/player";
import { fetchSpellsByIds } from "@/composables/spells/useSpellsByIds";
import { usePickerCharacter } from "@/composables/party/usePickerCharacter";
import { useAssignCharacterSpellSource, useCharacterSpells, useCharacterSpellsWithDetails } from "@/composables/party/useCharacterSpells";
import { countPreparedAgainstLimit } from "@/rules/preparedSpellCount";
import { grantedOutright } from "@/rules/spellGrantStats";
import SpellList from "@/components/spells/SpellList.vue";
import { useClassDefinitionsByIds } from "@/composables/rules/useClassDefinitionsByIds";
import { subclassExpandedSpellIds } from "@/levelup/subclassSpells";
import PlayerMySpells from "@/components/spells/PlayerMySpells.vue";
import PlayerInnateSpells from "@/components/spells/PlayerInnateSpells.vue";
import AddInnateSpellDialog from "@/components/spells/AddInnateSpellDialog.vue";
import PlayerSpellModal from "@/components/spells/PlayerSpellModal.vue";
import { rulesetRules } from "@/composables/party/useCharacterRuleset";
import RulesetReviewBanner from "@/components/common/feedback/RulesetReviewBanner.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import type { Spell } from "@/types/spell.types";
import type { CharacterClass } from "@/types/multiclass.types";
import { SPELL_SCHOOLS, computeMaxPrepared } from "@/types/spell.types";
import { useCharacterFeatures } from "@/composables/features/useCharacterFeatures";
import { poolHolder, poolLevel } from "@/rules/features/characterFeatures";
import { useCharacterClasses } from "@/composables/party/useCharacterClasses";
import { levelsSpent } from "@/lib/party/classLabel";
import { computeSpellcastingByClass } from "@/rules/spellcastingByClass";
import { useMemberScores } from "@/composables/party/useMemberScores";
import { castingFor, castingListName, limitAtClassLevel, subclassPreparedLimit } from "@/rules/subclassCasting";
import { provideCharacterRuleset, useRuleset } from "@/composables/rules/useRuleset";
import { getSpellPreparationPolicy, policyValueAtLevel } from "@/rules/spellPreparationPolicy";
import { useRulesetReviews, useAcknowledgeRulesetReviews } from "@/composables/player/useRulesetReviews";
import { useToast } from "@/composables/useToast";

const addInnateOpen = ref(false);

const selectedSpell = ref<Spell | null>(null);

// The browse list carries card fields only; the modal needs the whole spell.
async function openSpell(id: string) {
  try {
    const spell = (await fetchSpellsByIds([id])).get(id);
    if (!spell) throw new Error("Spell not found");
    selectedSpell.value = spell;
  } catch (error) {
    toast.error(toast.fromError(error));
  }
}

const LEVEL_FILTERS = [
  { value: "", label: "All" },
  { value: "0", label: "C" },
  { value: "1", label: "1" }, { value: "2", label: "2" }, { value: "3", label: "3" },
  { value: "4", label: "4" }, { value: "5", label: "5" }, { value: "6", label: "6" },
  { value: "7", label: "7" }, { value: "8", label: "8" }, { value: "9", label: "9" },
];

const playerUi = usePlayerUiStore();

// Which character this acts on is decided once, for all three pickers
// (usePickerCharacter): ?memberId= for a benched or pool character, refused when
// it names nobody the viewer owns, else the active one.
// Member first, then the scope, then every composable that reads an edition (useRuleset.ts).
const { resolvedMemberId, member, notFound } = usePickerCharacter();
provideCharacterRuleset(() => member.value);
const { ruleset } = useRuleset();

// The class the spell tabs are built around is the primary class row. A
// classless character has no rows, so no class and no spell tabs.
const memberClassEntry = computed(() => (characterClasses.value ?? []).find((entry) => entry.is_primary));
const memberClass = computed(() => memberClassEntry.value?.class_name ?? "");

const { data: characterClasses } = useCharacterClasses(resolvedMemberId);
const { data: rulesetReviews } = useRulesetReviews(resolvedMemberId);
const rulesetReviewClasses = computed(() => {
  const flaggedIds = new Set(
    (rulesetReviews.value ?? [])
      .filter((r) => r.flag_type === "class" || r.flag_type === "subclass")
      .map((r) => r.character_class_id)
      .filter((id): id is string => !!id),
  );
  return (characterClasses.value ?? [])
    .filter((entry) => flaggedIds.has(entry.id))
    .map((entry) => ({
      id: entry.id,
      label: entry.subclass_name ? `${entry.class_name} (${entry.subclass_name})` : entry.class_name,
    }));
});
const queryClient = useQueryClient();
const toast = useToast();
const { mutateAsync: acknowledgeRulesetReviews } = useAcknowledgeRulesetReviews();
const acknowledgingRulesetReview = ref(false);
async function acknowledgeRulesetReview() {
  if (!rulesetReviewClasses.value.length || acknowledgingRulesetReview.value || !resolvedMemberId.value) return;
  acknowledgingRulesetReview.value = true;
  try {
    await acknowledgeRulesetReviews({ partyMemberId: resolvedMemberId.value, flagTypes: ["class", "subclass"] });
    await queryClient.invalidateQueries({ queryKey: ["character_classes", resolvedMemberId.value] });
  } catch (e) {
    toast.error(toast.fromError(e, "Couldn't acknowledge the rule change."));
  } finally {
    acknowledgingRulesetReview.value = false;
  }
}
// The character's own definitions by id, not an edition-filtered list.
const { definitions: classDefinitions } = useClassDefinitionsByIds(characterClasses);
function definitionFor(entry: CharacterClass | null | undefined) {
  if (entry?.class_definition_kind === "system" && entry.class_definition_id) {
    return classDefinitions.value.system.find(definition => definition.id === entry.class_definition_id) ?? null;
  }
  if (entry?.class_definition_kind === "custom" && entry.class_definition_id) {
    return classDefinitions.value.custom.find(definition => definition.id === entry.class_definition_id) ?? null;
  }
  return null;
}
const subclassOfEntry = (entry: CharacterClass | null | undefined) =>
  classDefinitions.value.subclasses.find((s) => s.id === entry?.subclass_definition_id) ?? null;
const classData = computed(() => definitionFor(memberClassEntry.value));
// A row casts from its class, or from its subclass when the class does not (an Eldritch Knight).
const memberCasting = computed(() => castingFor(classData.value, subclassOfEntry(memberClassEntry.value)));
const memberPolicy = computed(() => memberClassEntry.value?.class_definition_kind === "custom"
  ? null
  : getSpellPreparationPolicy(memberClass.value, ruleset.value));
// The character's class row is pinned to its definition, which always carries a caster type; no row means no class, so no casting.
const casterType  = computed(() => memberPolicy.value?.casterType ?? memberCasting.value?.casterType ?? "none");
const maxPrepared = computed(() => {
  const policy = memberPolicy.value;
  if (policy) return policyValueAtLevel(policy.prepared, memberClassEntry.value?.levels ?? memberLevel.value);
  if (memberCasting.value?.source === "subclass" && member.value) {
    return subclassPreparedLimit(memberCasting.value, member.value, memberClassEntry.value?.levels ?? memberLevel.value);
  }
  return computeMaxPrepared(member.value ? { ...member.value, levels_spent: memberLevel.value } : null, classData.value, memberClass.value);
});
const memberName  = computed(() => member.value?.name ?? "");

/** Only classes this character actually has may be browsed as class spells. */
const availableSpellClasses = computed(() => {
  return [...new Set((characterClasses.value ?? []).map((entry) => entry.class_name))].sort();
});

const browseSourceClassId = computed(() =>
  (characterClasses.value ?? []).find(
    (entry) => entry.class_name === playerUi.playerSpellsClassFilter,
  )?.id ?? null,
);
const browseClassName = computed(() => playerUi.playerSpellsClassFilter);
const browseClassEntry = computed(() => (characterClasses.value ?? []).find(
  entry => entry.id === browseSourceClassId.value,
));
// A 2014 Warlock patron's expanded list is chosen from like the class's own.
const browseExpandedIds = computed(() => subclassExpandedSpellIds(subclassOfEntry(browseClassEntry.value) ?? undefined, browseClassEntry.value?.subclass_variant ?? null));
const browseClassData = computed(() => definitionFor(browseClassEntry.value));
const browseCasting = computed(() => castingFor(browseClassData.value, subclassOfEntry(browseClassEntry.value)));
// The spell list the browsed row draws from: a subclass caster's own list ("Wizard" for a Fighter), else its class.
const browseListName = computed(() => castingListName(browseClassName.value, browseCasting.value));
const browsePolicy = computed(() => browseClassEntry.value?.class_definition_kind === "custom"
  ? null
  : getSpellPreparationPolicy(browseClassName.value, ruleset.value));
// The browsed class is one of the character's own rows, so it comes with its definition.
const browseCasterType = computed(() =>
  browsePolicy.value?.casterType ?? browseCasting.value?.casterType ?? "none",
);

// Levels spent on classes (all of a multiclass character's rows summed), at least 1. Never `member.level`: that also counts
// levels not yet given to a class, which prepare and know nothing.
const memberLevel = computed(() => Math.max(1, levelsSpent(characterClasses.value)));

// The character's slots, as the database derives them from every class row (multiclass, Pact and created slots included).
const effectiveSpellSlots = computed(() => member.value?.spell_slots ?? []);

// Spell attack bonus and save DC

// The primary row's DC and attack come from the same per-class stats every
// other surface reads, so a subclass caster's own ability is used.
// Exactly the primary row's: another class's DC under the primary's header would be a wrong number.
const primaryStats = computed(() => {
  const id = memberClassEntry.value?.id;
  return id ? spellcastingByClass.value.find((entry) => entry.classId === id) ?? null : null;
});
// A casting class whose definition names no ability has no DC to show; say so instead of guessing.
const missingCastingAbility = computed(() =>
  casterType.value !== "none" && !!memberClassEntry.value && !primaryStats.value && !!member.value);
const spellAttackBonus = computed(() => casterType.value === "none" ? null : primaryStats.value?.attack ?? null);

const spellSaveDc = computed(() => casterType.value === "none" ? null : primaryStats.value?.dc ?? null);

// Per-class spell DC / attack for multiclass casters. PlayerMySpells picks
// the right row for each spell entry via source_class_id. Empty for single-
// class characters — the legacy spellAttackBonus / spellSaveDc props remain
// the source of truth in that case.
// The scores in effect (gear and features over the stored ones): each class's save DC and attack read these. The prepared-spell count stays on the stored ones, as the server checks it.
const { scoresOf } = useMemberScores();

const spellcastingByClass = computed(() => {
  const m = member.value;
  const list = characterClasses.value ?? [];
  if (!m || list.length === 0) return [];
  return computeSpellcastingByClass(
    { ...m, ...scoresOf(m) },
    list,
    classDefinitions.value,
    ruleset.value,
  );
});

// Innate Sorcery and Sorcery Points belong to whoever holds the pool (#911 wave 9), by what the class grants and not by
// its name: the level it counts at, and the class row whose spells it boosts (a spell's `source_class_id`).
// One feature graph for the viewed member: the sorcery pools below and the spell-damage riders of both spell tabs (#1409) read it.
const features = useCharacterFeatures(member);
const { granted: grantedFeatures } = features;
const sorceryKeys = ["sorcery_points", "innate_sorcery"] as const;
const sorceryHolder = computed(() => poolHolder(grantedFeatures.value, sorceryKeys));
const sorceryLevel = computed(() => poolLevel(grantedFeatures.value, sorceryKeys));
const sorceryClassId = computed(() => {
  const name = sorceryHolder.value?.className;
  return (characterClasses.value ?? []).find((entry) => entry.class_name === name)?.id ?? null;
});

// Character spells — IDs used for button state in browse tab
const { data: characterSpells }        = useCharacterSpells(resolvedMemberId);
// Details (with spell level) used for accurate known/cantrip counts
const { data: characterSpellsDetails } = useCharacterSpellsWithDetails(resolvedMemberId);
const rulesetReviewSpells = computed(() => {
  const flaggedIds = new Set(
    (rulesetReviews.value ?? [])
      .filter((r) => r.flag_type === "spell")
      .map((r) => r.character_spell_id)
      .filter((id): id is string => !!id),
  );
  return (characterSpellsDetails.value ?? []).filter((entry) => flaggedIds.has(entry.id));
});
const acknowledgingSpellRulesetReview = ref(false);
async function acknowledgeSpellRulesetReview() {
  if (!rulesetReviewSpells.value.length || acknowledgingSpellRulesetReview.value || !resolvedMemberId.value) return;
  acknowledgingSpellRulesetReview.value = true;
  try {
    await acknowledgeRulesetReviews({ partyMemberId: resolvedMemberId.value, flagTypes: ["spell"] });
    await queryClient.invalidateQueries({ queryKey: ["characterSpellsDetails", resolvedMemberId.value] });
    await queryClient.invalidateQueries({ queryKey: ["characterSpells", resolvedMemberId.value] });
  } catch (e) {
    toast.error(toast.fromError(e, "Couldn't acknowledge the rule change."));
  } finally {
    acknowledgingSpellRulesetReview.value = false;
  }
}
const { mutate: assignSpellSource, isPending: isAssigningSource } = useAssignCharacterSpellSource();
const legacySpells = computed(() => (characterSpellsDetails.value ?? []).filter((entry) =>
  (!entry.source_type || entry.source_type === "class") && !entry.source_class_id,
));
function sourceChoicesFor(spell: Spell) {
  return (characterClasses.value ?? []).filter((entry) =>
    spell.classes.includes(castingListName(entry.class_name, castingFor(definitionFor(entry), subclassOfEntry(entry)))) || subclassExpandedSpellIds(subclassOfEntry(entry), entry.subclass_variant).includes(spell.id));
}
function assignLegacySource(id: string, sourceClassId: string) {
  if (!resolvedMemberId.value || !sourceClassId) return;
  assignSpellSource({ id, partyMemberId: resolvedMemberId.value, sourceClassId });
}

// Separate class spells (slot-based) from innate (racial/feat/item)
const classSpells  = computed(() => (characterSpells.value ?? []).filter(cs => !cs.source_type || cs.source_type === "class"));
const innateSpells = computed(() => (characterSpellsDetails.value ?? []).filter(cs => cs.source_type && cs.source_type !== "class"));

const browseClassSpells = computed(() => classSpells.value.filter((spell) => {
  if (browseSourceClassId.value) return spell.source_class_id === browseSourceClassId.value;
  // Legacy class spells predate source_class_id; associate them with the
  // character's original class until the player explicitly re-sources them.
  return !spell.source_class_id && playerUi.playerSpellsClassFilter === memberClass.value;
}));
// What a feature already gives outright is not learned again (the server refuses it).
const grantedSpellIds = computed(() => characterSpells.value?.filter(grantedOutright).map((spell) => spell.spell_id));
const browseKnownSpellIds = computed(() => browseClassSpells.value.map((spell) => spell.spell_id));
const browsePreparedSpellIds = computed(() =>
  browseClassSpells.value.filter((spell) => spell.is_prepared).map((spell) => spell.spell_id),
);
const browseClassSpellDetails = computed(() => (characterSpellsDetails.value ?? []).filter(spell => {
  if (spell.source_type && spell.source_type !== "class") return false;
  if (browseSourceClassId.value) return spell.source_class_id === browseSourceClassId.value;
  return !spell.source_class_id && playerUi.playerSpellsClassFilter === memberClass.value;
}));
const browseKnownCantripCount = computed(() => browseClassSpellDetails.value.filter(spell => spell.spell?.level === 0).length);
const browsePreparedSpellCount = computed(() => browseClassSpellDetails.value.filter(spell =>
  spell.spell?.level > 0 && spell.is_prepared && !spell.always_prepared).length);
// Cantrips and spells are separate pools — spells_known table never includes cantrips
const knownCount    = computed(() => (characterSpellsDetails.value ?? []).filter(cs => (!cs.source_type || cs.source_type === "class") && cs.spell?.level > 0).length);
const cantripCount  = computed(() => (characterSpellsDetails.value ?? []).filter(cs => (!cs.source_type || cs.source_type === "class") && cs.spell?.level === 0).length);
// Same definition as the banner inside the Prepared tab: spells counted against the limit.
const preparedCount = computed(() => countPreparedAgainstLimit(
  (characterSpellsDetails.value ?? []).filter(cs => !cs.source_type || cs.source_type === "class"),
));
const innateCount   = computed(() => innateSpells.value.length);
const maxKnown      = computed(() => {
  const m = member.value;
  if (!m || casterType.value !== "known") return null;
  const table = memberCasting.value?.spellsKnown;
  if (!table) return null;
  return limitAtClassLevel(table, memberClassEntry.value?.levels ?? memberLevel.value);
});
const maxCantrips   = computed(() => {
  const m = member.value;
  if (!m) return null;
  if (memberPolicy.value) {
    return policyValueAtLevel(memberPolicy.value.cantrips, memberClassEntry.value?.levels ?? memberLevel.value);
  }
  const table = memberCasting.value?.cantripsKnown;
  if (!table) return null;
  return limitAtClassLevel(table, memberClassEntry.value?.levels ?? memberLevel.value);
});

// ── Tabs ───────────────────────────────────────────────────────────────────────
type TabId = "prepared" | "spellbook" | "innate" | "browse";

const allSpellsLabel = computed(() =>
  memberClass.value && (casterType.value === "prepared" || casterType.value === "known")
    ? `All ${castingListName(memberClass.value, memberCasting.value)} Spells`
    : "All Spells",
);

// Innate tab — always present so players can add racial/feat spells at any time
const innateTab = computed(() => ({
  id: "innate" as TabId,
  label: "Innate",
  count: innateCount.value || null,
  max: null, cantrips: null, maxCantrips: null,
}));

const tabs = computed(() => {
  const type = casterType.value;
  const cls  = memberClass.value;

  if (type === "spellbook") return [
    { id: "prepared" as TabId,  label: "Prepared",  count: preparedCount.value, max: maxPrepared.value, cantrips: null, maxCantrips: null },
    { id: "spellbook" as TabId, label: "Spellbook", count: knownCount.value,    max: null, cantrips: null, maxCantrips: null },
    innateTab.value,
    { id: "browse" as TabId,    label: "All Spells", count: null,               max: null, cantrips: null, maxCantrips: null },
  ];
  if (type === "prepared") return [
    { id: "prepared" as TabId, label: "Prepared",           count: preparedCount.value, max: maxPrepared.value, cantrips: null, maxCantrips: null },
    innateTab.value,
    { id: "browse" as TabId,   label: allSpellsLabel.value, count: null,               max: null, cantrips: null, maxCantrips: null },
  ];
  if (type === "known") return [
    { id: "spellbook" as TabId, label: `Known ${cls ? cls : ""}`.trim(), count: knownCount.value, max: maxKnown.value, cantrips: cantripCount.value, maxCantrips: maxCantrips.value },
    innateTab.value,
    { id: "browse" as TabId,    label: allSpellsLabel.value,             count: null,              max: null,          cantrips: null,               maxCantrips: null },
  ];
  // none — innate + browse
  return [
    innateTab.value,
    { id: "browse" as TabId, label: "All Spells", count: null, max: null, cantrips: null, maxCantrips: null },
  ];
});

const defaultTab = computed((): TabId => tabs.value[0].id);
const route = useRoute();
const hasQueryTab = !!route.query.tab;
const activeTab = ref<TabId>(
  (route.query.tab as TabId | undefined) ?? defaultTab.value,
);

// activeTab is seeded above before useParty()/useCharacterClasses() resolve, so on a cold
// load casterType is still "none" and defaultTab picks the wrong tab (e.g. Innate
// instead of Prepared). Once caster type settles, correct the tab — but only if the
// user hasn't already picked one themselves and the URL didn't request one explicitly.
const userSelectedTab = ref(false);

function selectTab(id: TabId) {
  userSelectedTab.value = true;
  activeTab.value = id;
}

watch(casterType, () => {
  if (!hasQueryTab && !userSelectedTab.value) activeTab.value = defaultTab.value;
});

// ── Filters (browse tab) ───────────────────────────────────────────────────────
// Filter state lives in a domain UI store so it survives navigation within a session.
const search = refDebounced(computed(() => playerUi.playerSpellsSearch), 400);

// When the played character changes, reset everything. The class filter goes
// to "" so the watcher below picks the new character's primary class once its
// rows are in; seeding it here would read a class that has not loaded yet.
watch(resolvedMemberId, () => {
  playerUi.playerSpellsClassFilter = "";
  userSelectedTab.value = false;
  activeTab.value = defaultTab.value;
});

// Keep a class the user already picked; otherwise open on the primary class
// (class rows can arrive after the party, so this reruns as they land), and
// never retain a filter from a previously viewed character.
watch([availableSpellClasses, memberClass, resolvedMemberId], ([classes]) => {
  if (classes.includes(playerUi.playerSpellsClassFilter)) return;
  playerUi.playerSpellsClassFilter = classes.includes(memberClass.value) ? memberClass.value : (classes[0] ?? "");
}, { immediate: true });

function setLevelFilter(value: string) {
  playerUi.playerSpellsLevelFilter = value;
}
</script>
