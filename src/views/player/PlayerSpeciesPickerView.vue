<template>
  <div class="space-y-6 pb-8">
    <PickerCharacterNotFound v-if="notFound" />
    <template v-else>
    <!-- The top bar names the page and the active character, and the card in
         use carries a check. Only a pick for another character (`?memberId=`)
         needs saying, so the player sees whose sheet changes. -->
    <p v-if="isOtherCharacter && me" class="text-body text-muted-foreground italic">Choosing for {{ me.name }}</p>

    <!-- Filter bar -->
    <ListFilterBar
      :has-active-filters="speciesUi.speciesHasActiveFilters"
      @clear="speciesUi.resetSpeciesFilters()"
    >
      <ListSearchInput v-model="speciesUi.speciesSearch" placeholder="Search species…" />
      <ListFilterGroup
        v-model="speciesUi.speciesFilterSize"
        :options="SIZE_OPTIONS"
        aria-label="Species size filter"
      />
    </ListFilterBar>

    <!-- Species grid -->
    <SpeciesList
      :select-mode="true"
      :readonly="true"
      :selected-id="currentSpeciesId || undefined"
      @select="onSelect"
    />

    <!-- Confirmation panel -->
    <AppModal :open="!!pendingSpecies" size="md" align="sheet" @close="cancel">
      <ModalHeader
        :title="pendingSpecies?.name ?? ''"
        :subtitle="subtitle"
      />

      <!-- Scrolls because the shell caps the panel at the viewport, where the old
           hand-rolled panel simply overflowed it. -->
      <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 space-y-4">
        <!-- Subrace picker (when species has subraces) -->
        <div v-if="pendingSpecies?.subraces?.length">
          <p class="text-eyebrow font-semibold text-muted-foreground mb-2">VARIANT</p>
          <AppSelect
            v-model="selectedSubrace"
            tone="filled"
            size="body"
            weight="normal"
            block
          >
            <option value="">None</option>
            <option v-for="sr in pendingSpecies.subraces" :key="sr.name" :value="sr.name">
              {{ sr.name }}
            </option>
          </AppSelect>
        </div>

        <!-- Languages to be added -->
        <div v-if="languagesToAdd.length > 0">
          <p class="text-eyebrow font-semibold text-muted-foreground mb-2">
            LANGUAGES GRANTED
          </p>
          <div class="flex flex-wrap gap-1.5">
            <span
              v-for="l in languagesToAdd"
              :key="l"
              class="px-2 py-0.5 rounded-full bg-primary/10 text-label-lg text-primary"
            >
              {{ l }}
            </span>
          </div>
        </div>

        <!-- Speed note -->
        <p
          v-if="newWalk !== null && newWalk !== me?.speed"
          class="text-caption text-muted-foreground italic"
        >
          Walk speed will be updated to {{ newWalk }} ft.
        </p>
        <p v-if="needsSubrace" class="text-caption text-muted-foreground italic">
          Choose a variant: it sets this species' speed.
        </p>

        <!-- Free-pick spell grants -->
        <div v-if="freePickGrants.length > 0">
          <p class="text-eyebrow font-semibold text-muted-foreground mb-2">
            SPELLS REQUIRING YOUR CHOICE
          </p>
          <div class="space-y-1">
            <div
              v-for="grant in freePickGrants"
              :key="grant.spell_name"
              class="flex items-center gap-2 px-2 py-1 rounded bg-tone-caution/10 border border-tone-caution/20"
            >
              <div class="h-1.5 w-1.5 rounded-full bg-tone-caution shrink-0" />
              <span class="text-body text-foreground flex-1">{{ grant.spell_name }}</span>
              <span class="text-caption-sm text-ink-caution">
                {{ grant.uses_per_day === null ? "At will" : `${grant.uses_per_day}/day` }}
              </span>
            </div>
          </div>
          <p class="text-caption text-muted-foreground italic mt-1.5">
            You'll be taken to your Innate Spells to add these manually.
          </p>
        </div>
      </div>

      <!-- Action buttons -->
      <div class="shrink-0 flex gap-3 px-5 pb-5">
        <AppButton variant="subtle" size="md" class="flex-1" label="Cancel" @click="cancel" />
        <AppButton
          variant="primary"
          size="md"
          class="flex-1"
          :disabled="saving || needsSubrace || meClasses === undefined"
          :title="needsSubrace ? 'Choose a variant first' : undefined"
          :label="saving ? 'Saving…' : 'Confirm & Apply'"
          @click="confirm"
        />
      </div>
    </AppModal>
    </template>
  </div>
</template>

<script setup lang="ts">
import PickerCharacterNotFound from "@/components/player/PickerCharacterNotFound.vue";
import { ref, computed } from "vue";
import { useRouter } from "vue-router";
import { useSpeciesUiStore } from "@/stores/ui/species";
import { useUpdatePartyMember } from "@/composables/party/useParty";
import { useCharacterClasses } from "@/composables/party/useCharacterClasses";
import { speciesGrantLevel } from "@/lib/party/speciesGrantLevel";
import SpeciesList from "@/components/species/SpeciesList.vue";
import ListFilterBar from "@/components/common/list/ListFilterBar.vue";
import ListSearchInput from "@/components/common/list/ListSearchInput.vue";
import ListFilterGroup from "@/components/common/list/ListFilterGroup.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import ModalHeader from "@/components/common/overlays/ModalHeader.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import type { Species } from "@/types/species.types";
import { applySpeciesSpellGrants, removeSpeciesSpellGrants } from "@/composables/party/useCharacterSpells";
import { usePickerCharacter } from "@/composables/party/usePickerCharacter";
import { provideCharacterRuleset } from "@/composables/rules/useRuleset";
import { effectiveLanguages, effectiveSize, effectiveSpeed, walkSpeedFromSubrace } from "@/rules/speciesStats";
import { useAllSpecies } from "@/composables/rules/useSpecies";

const SIZE_OPTIONS = [
  { value: "all", label: "All" },
  { value: "tiny", label: "Tiny" },
  { value: "small", label: "Small" },
  { value: "medium", label: "Medium" },
  { value: "large", label: "Large" },
] as const;

const router = useRouter();
const speciesUi = useSpeciesUiStore();
const { mutateAsync: update } = useUpdatePartyMember();

// Member first, then the scope. Which character this acts on is decided once, for all
// three pickers (usePickerCharacter): ?memberId= for a benched or pool character,
// refused when it names nobody the viewer owns, else the active one.
const { member: me, notFound, isOtherCharacter, afterChangeRoute } = usePickerCharacter();
const { data: meClasses } = useCharacterClasses(computed(() => me.value?.id));

/** The level species spells are granted at (`speciesGrantLevel`); refuses to guess before the class rows have loaded. */
function grantLevel(): number {
  if (meClasses.value === undefined) throw new Error("The character's classes have not loaded yet");
  return speciesGrantLevel(meClasses.value);
}
// Species are build rules: the list shown is the character's edition (useRuleset.ts).
provideCharacterRuleset(() => me.value);
const { data: allSpecies } = useAllSpecies();

const currentSpeciesId = computed(() => me.value?.species_id ?? "");

// ── Confirmation panel state ──────────────────────────────────────────────────

const pendingSpecies = ref<Species | null>(null);
const selectedSubrace = ref("");
const saving = ref(false);

/** Free-pick grants relevant to the selected subrace that need manual spell selection */
const freePickGrants = computed(() =>
  (pendingSpecies.value?.granted_spells ?? []).filter(
    (g) =>
      g.spell_id === null &&
      (g.subrace === null || g.subrace === (selectedSubrace.value || null)),
  ),
);

/** Languages from the new species and variant that the member doesn't already have. */
const languagesToAdd = computed(() => {
  if (!pendingSpecies.value || !me.value) return [];
  return effectiveLanguages(pendingSpecies.value, selectedSubrace.value).filter(
    (l) => !me.value!.languages.includes(l),
  );
});

const newWalk = computed(() =>
  pendingSpecies.value ? (effectiveSpeed(pendingSpecies.value, selectedSubrace.value)?.walk ?? null) : null,
);

/** A species that leaves its walk speed to the variant cannot be applied without one. */
const needsSubrace = computed(
  () => !!pendingSpecies.value && walkSpeedFromSubrace(pendingSpecies.value) && !selectedSubrace.value,
);

const subtitle = computed(() => {
  const sp = pendingSpecies.value;
  if (!sp) return "—";
  const size = effectiveSize(sp, selectedSubrace.value);
  return [size, newWalk.value !== null ? `${newWalk.value} ft` : null].filter(Boolean).join(" · ") || "—";
});

function onSelect(species: Species) {
  pendingSpecies.value = species;
  selectedSubrace.value = "";
}

function cancel() {
  pendingSpecies.value = null;
  selectedSubrace.value = "";
}

async function confirm() {
  if (!me.value || !pendingSpecies.value || needsSubrace.value) return;
  saving.value = true;
  try {
    // Read before anything is written: it throws while the class rows are unknown, and thrown after the old species'
    // spells were removed it would leave the character with none.
    const level = grantLevel();
    // Strip the OLD species' grants before applying the new ones — otherwise a
    // Tiefling→Dwarf switch keeps Infernal + Thaumaturgy. Mirrors the background
    // picker's computeRemovals: drop old-species languages the new one doesn't
    // also grant (can't distinguish a language also granted by another source —
    // same limitation as the background flow).
    const oldSpecies = (allSpecies.value ?? []).find((s) => s.id === me.value!.species_id) ?? null;
    const newLangs = effectiveLanguages(pendingSpecies.value, selectedSubrace.value);
    const languagesToRemove = (oldSpecies ? effectiveLanguages(oldSpecies, me.value.subrace) : []).filter((l) => !newLangs.includes(l));
    const updatedLanguages = [
      ...me.value.languages.filter((l) => !languagesToRemove.includes(l)),
      ...languagesToAdd.value,
    ];
    await update({
      id: me.value.id,
      update: {
        species_id: pendingSpecies.value.id,
        subrace: selectedSubrace.value || null,
        languages: updatedLanguages,
        ...(newWalk.value !== null ? { speed: newWalk.value } : {}),
      },
    });
    // Drop the old species' innate spells, then seed the new species' grants
    // (returns free-pick grants to surface to the player).
    await removeSpeciesSpellGrants(me.value.id);
    const freePicks = await applySpeciesSpellGrants(
      me.value.id, pendingSpecies.value, level, selectedSubrace.value || null,
    );
    // Navigate to innate spells tab so player can complete any free-pick selections
    if (freePicks.length > 0) {
      router.push({ name: "play-spells", query: { tab: "innate", ...(isOtherCharacter.value ? { memberId: me.value.id } : {}) } });
    } else {
      router.push(afterChangeRoute(me.value));
    }
  } finally {
    saving.value = false;
  }
}
</script>
