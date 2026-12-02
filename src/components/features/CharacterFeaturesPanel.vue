<template>
  <div class="space-y-4">
    <div
      v-if="error"
      role="alert"
      class="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-body text-destructive"
    >
      Couldn't load this character's features: {{ error.message }}
    </div>

    <template v-if="pending">
      <div
        v-for="n in 2"
        :key="n"
        class="rounded-lg border border-border bg-card overflow-hidden animate-pulse"
      >
        <div class="px-4 py-2.5 border-b border-border">
          <div class="h-3 w-32 rounded bg-muted" />
        </div>
        <div class="divide-y divide-border">
          <div v-for="i in 4" :key="i" class="px-4 py-2.5 flex items-center gap-3">
            <div class="h-2.5 w-8 rounded bg-muted shrink-0" />
            <div class="h-2.5 rounded bg-muted" :style="`width: ${50 + i * 12}%`" />
          </div>
        </div>
      </div>
    </template>
    <template v-else>
      <CharacterFeatureGroup
        v-for="group in classGroups"
        :key="group.className"
        :title="`${group.className} ${group.level}`"
        :subtitle="group.subclassName"
        :features="group.features"
        :pools="pools"
        :remaining="remaining"
        :class-choices="classChoices"
        :names="names"
        :readonly="readonly"
        :gaps="gaps"
        :choosable="saveChoice !== undefined"
        @choose="openGap"
        @spend="(key: string, amount: number) => emit('spend', key, amount)"
        @restore="(key: string, amount: number) => emit('restore', key, amount)"
        @navigate-spells="emit('navigate-spells')"
      />
      <CharacterFeatureGroup
        v-if="extras.length > 0"
        title="Extra features"
        :features="extras"
        :pools="pools"
        :remaining="remaining"
        :class-choices="classChoices"
        :names="names"
        :readonly="readonly"
        @spend="(key: string, amount: number) => emit('spend', key, amount)"
        @restore="(key: string, amount: number) => emit('restore', key, amount)"
      />
      <CharacterFeatureGroup
        v-for="group in speciesGroups"
        :key="group.title"
        :title="group.title"
        :subtitle="group.subtitle"
        :features="group.features"
        :pools="pools"
        :remaining="remaining"
        :class-choices="classChoices"
        :names="names"
        :readonly="readonly"
        @spend="(key: string, amount: number) => emit('spend', key, amount)"
        @restore="(key: string, amount: number) => emit('restore', key, amount)"
        @navigate-spells="emit('navigate-spells')"
      />
      <CharacterFeatureGroup
        v-if="feats.length > 0"
        title="Feats"
        :features="feats"
        :pools="pools"
        :remaining="remaining"
        :class-choices="classChoices"
        :names="names"
        :readonly="readonly"
        @spend="(key: string, amount: number) => emit('spend', key, amount)"
        @restore="(key: string, amount: number) => emit('restore', key, amount)"
      />
    </template>
    <ChoiceGapDialog
      v-if="ruleset !== undefined"
      :gap="opened"
      :ruleset="ruleset"
      :saving="saving"
      @close="opened = null"
      @save="save"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import ChoiceGapDialog from "@/components/features/ChoiceGapDialog.vue";
import { choiceGaps, type ChoiceGap } from "@/components/features/choiceGaps";
import CharacterFeatureGroup from "@/components/features/CharacterFeatureGroup.vue";
import { pickIdsOf, spellPickIdsOf, type PickNames } from "@/components/features/featurePicks";
import { useFeaturesByIds } from "@/composables/rules/useFeatures";
import { useSpellsByIds } from "@/composables/spells/useSpellsByIds";
import { isClassGrant, isFightingStyleOptionFeature, type GrantedFeature, type ResourcePool } from "@/rules/features/characterFeatures";
import { isFightingStyleChoice } from "@/rules/features/fightingStyle";
import type { Remaining } from "@/rules/features/uses";
import type { RulesetKey } from "@/types/ruleset.types";
import { useToast } from "@/composables/useToast";

/**
 * Everything a character's features and feats add up to, as the Features tab
 * shows it: a card list per class, then the feats. Reads only what it is given
 * (plus the names behind id-shaped picks); the tab does the spending.
 */
const { granted, pools, remaining, classChoices, pending, error, readonly = false, ruleset, saveChoice } = defineProps<{
  granted: GrantedFeature[];
  pools: readonly ResourcePool[];
  remaining: (key: string) => Remaining;
  classChoices: Record<string, unknown>;
  pending: boolean;
  error: Error | null;
  readonly?: boolean;
  /** The character's ruleset; without it a choice owed is not offered (no option list to show). */
  ruleset?: RulesetKey;
  /**
   * Stores picks into `class_choices[key]`. Given only to a viewer who may make the choice: the owner and the DM, never a
   * caretaker (the server refuses them), so without it a choice owed shows as a gap with no button.
   */
  saveChoice?: (key: string, picks: string[]) => Promise<void>;
}>();

const emit = defineEmits<{
  spend: [key: string, amount: number];
  restore: [key: string, amount: number];
  "navigate-spells": [];
}>();

interface ClassGroup {
  className: string;
  subclassName: string | null;
  level: number;
  features: GrantedFeature[];
}

const classGroups = computed<ClassGroup[]>(() => {
  const groups = new Map<string, ClassGroup>();
  // A class that has its Fighting Style card shows the pick there; the style's own card would say it twice (#1391).
  const classesWithStyleCard = new Set<string>();
  for (const g of granted) {
    if (isClassGrant(g.grant) && g.mechanics.choices?.some(isFightingStyleChoice) === true) classesWithStyleCard.add(g.grant.className);
  }
  for (const g of granted) {
    // A species' traits have their own groups (`speciesGroups`), not a class's.
    if (!isClassGrant(g.grant)) continue;
    if (isFightingStyleOptionFeature(g.feature.id) && classesWithStyleCard.has(g.grant.className)) continue;
    const existing = groups.get(g.grant.className);
    if (existing) {
      existing.features.push(g);
    } else {
      groups.set(g.grant.className, {
        className: g.grant.className,
        subclassName: g.grant.subclassName,
        level: g.grant.classLevel,
        features: [g],
      });
    }
  }
  return [...groups.values()];
});

/** Choices owed and not made (#1391); only when the ruleset is known, so the picker can list what to pick from. */
const gaps = computed(() => (ruleset === undefined ? new Map<string, ChoiceGap[]>() : choiceGaps(granted, classChoices)));
const opened = ref<ChoiceGap | null>(null);
const saving = ref(false);
const toast = useToast();

function openGap(gap: ChoiceGap) {
  opened.value = gap;
}

async function save(key: string, picks: string[]) {
  if (saveChoice === undefined || saving.value) return;
  saving.value = true;
  try {
    await saveChoice(key, picks);
    opened.value = null;
  } catch (e) {
    toast.error(toast.fromError(e, "Couldn't save that choice."));
  } finally {
    saving.value = false;
  }
}

const feats = computed(() => granted.filter((g) => g.grant.kind === "feat"));
/**
 * A species' traits and a chosen subrace's, as feature cards like any other (#1305 wave 3): a trait with uses shows its
 * pips and spends them, one with passive effects lists what it does.
 */
const speciesGroups = computed(() => {
  const groups: { title: string; subtitle: string | null; features: GrantedFeature[] }[] = [];
  for (const kind of ["species", "subrace"] as const) {
    const features = granted.filter((g) => g.grant.kind === kind);
    const grant = features[0]?.grant;
    if (grant === undefined || (grant.kind !== "species" && grant.kind !== "subrace")) continue;
    groups.push(
      kind === "species"
        ? { title: "Species traits", subtitle: grant.speciesName, features }
        : { title: "Subrace traits", subtitle: grant.subraceName, features },
    );
  }
  return groups;
});
/** What was given to this one character outside its classes (`class_choices.granted_features`), under its own heading. */
const extras = computed(() => granted.filter((g) => g.grant.kind === "granted"));

// A pick can name a feature by id (a feat taken at an Ability Score Improvement);
// the granted ones are already loaded, the rest are fetched by id.
const grantedNames = computed(() => new Map(granted.map((g) => [g.feature.id, g.feature.name])));
const unknownPickIds = computed(() =>
  pickIdsOf(granted.map((g) => g.mechanics), classChoices).filter((id) => !grantedNames.value.has(id)),
);
const { data: fetchedFeatures } = useFeaturesByIds(unknownPickIds);
const fetchedNames = computed(() => new Map((fetchedFeatures.value ?? []).map((f) => [f.id, f.name])));

// A spell pick holds spell ids, which are not features: they resolve through the spells.
const { data: spellsById } = useSpellsByIds(() => spellPickIdsOf(granted.map((g) => g.mechanics), classChoices));

const names: PickNames = {
  feature: (id) => grantedNames.value.get(id) ?? fetchedNames.value.get(id) ?? null,
  spell: (id) => spellsById.value.get(id)?.name ?? null,
};
</script>
