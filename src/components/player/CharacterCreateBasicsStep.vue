<template>
  <div class="space-y-5">

    <!-- Portrait + name -->
    <div class="flex gap-4">
      <div class="w-28 shrink-0">
        <ImageUpload bucket="npc-portraits" :model-value="portraitUrl || null" :focal-point="focalPoint"
          show-focal-point
          @update:model-value="portraitUrl = $event ?? ''"
          @update:focal-point="focalPoint = $event" />
      </div>
      <div class="flex-1 flex flex-col gap-2">
        <div class="flex items-end gap-2">
          <label class="block min-w-0 flex-1">
            <span class="field-label">Character Name *</span>
            <AppInput v-model="f.name" tone="filled" size="body" placeholder="Aric Stormblade" autofocus />
          </label>
          <CharacterNameDie />
        </div>
        <label class="block">
          <span class="field-label">Player Name</span>
          <AppInput v-model="f.player_name" tone="filled" size="body"
            :placeholder="auth.membership?.display_name ?? 'Your name'" />
        </label>
      </div>
    </div>

    <!-- Species picker -->
    <div class="space-y-3">
      <p class="text-label-lg font-semibold text-muted-foreground">SPECIES</p>
      <div v-if="!speciesChoices?.length" class="rounded-lg border border-border bg-card p-6 text-center">
        <p class="text-body text-muted-foreground italic">No species are available for this edition yet. Skip for now.</p>
      </div>
      <div v-else class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <button v-for="sp in speciesChoices" :key="sp.id" type="button"
          class="flex flex-col rounded-lg border bg-card overflow-hidden text-left transition-all"
          :class="f.species_id === sp.id
            ? 'border-primary ring-1 ring-primary'
            : 'border-border hover:border-primary/40'"
          @click="onSpeciesSelect(sp.id)">
          <!-- A direct-child plate: the vellum theme insets it and draws the double ink frame. -->
          <div v-if="sp.image_url && !lowArt" class="relative h-24 shrink-0 overflow-hidden bg-muted">
            <FocalImage :src="sp.image_url" :alt="sp.name" format="landscape"
              :focal-point="sp.focal_point ?? null" record />
          </div>
          <div class="px-3 py-2 flex items-start gap-2">
            <div class="flex-1 min-w-0">
              <p class="text-heading-sm font-bold text-foreground">{{ sp.name }}</p>
              <p v-if="traitPreview(sp)" class="text-caption text-muted-foreground mt-0.5 line-clamp-1">
                {{ traitPreview(sp) }}
              </p>
            </div>
            <div class="flex flex-col items-end gap-1 shrink-0">
              <TagChip v-if="shownSize(sp)" class="capitalize">
                {{ shownSize(sp) }}
              </TagChip>
              <span v-if="shownWalk(sp) !== null" class="text-caption-sm text-muted-foreground">
                {{ shownWalk(sp) }} ft
              </span>
              <span v-if="sp.subraces?.length" class="text-caption-sm text-muted-foreground/60">
                {{ sp.subraces.length }} variant{{ sp.subraces.length > 1 ? 's' : '' }}
              </span>
            </div>
          </div>
        </button>
      </div>

      <!-- Subrace picker -->
      <div v-if="subraceOptions.length > 0"
        class="rounded-lg border border-primary/30 bg-primary/5 p-3 space-y-2">
        <p class="text-label-lg font-semibold text-primary">CHOOSE A VARIANT</p>
        <div class="flex flex-wrap gap-2">
          <AppButton
            v-for="sr in subraceOptions" :key="sr"
            variant="subtle"
            size="sm"
            :active="f.subrace === sr"
            surface="card"
            :label="sr"
            @click="onSubraceSelect(f.subrace === sr ? '' : sr)"
          />
        </div>
        <p v-if="selectedSpecies && walkSpeedFromSubrace(selectedSpecies) && !f.subrace" class="text-caption text-muted-foreground italic">
          Choose a variant: it sets size and speed.
        </p>
      </div>

      <p v-if="f.species_id" class="text-label-lg text-primary/70 text-center">
        ✓ {{ selectedSpecies?.name }} selected{{ f.subrace ? `, ${f.subrace}` : '' }}
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import TagChip from "@/components/common/TagChip.vue";
import ImageUpload from "@/components/common/media/ImageUpload.vue";
import FocalImage from "@/components/common/media/FocalImage.vue";
import { useLowArt } from "@/composables/useLowArt";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import CharacterNameDie from "@/components/player/CharacterNameDie.vue";
import { useCharacterNameField } from "@/composables/party/useCharacterFamiliarFields";
import type { Species } from "@/types/species.types";
import { effectiveSize, effectiveSpeed, walkSpeedFromSubrace } from "@/rules/speciesStats";
import { featureMapOf, traitIdsOf } from "@/rules/speciesTraits";
import { useSpeciesTraits } from "@/composables/features/useSpeciesGrants";
import type { CharacterCreationForm } from "@/composables/party/useCharacterCreationForm";

const { form } = defineProps<{ form: CharacterCreationForm }>();
const { lowArt } = useLowArt();
useCharacterNameField(form.f);

const { f, auth, portraitUrl, focalPoint, speciesChoices, selectedSpecies, subraceOptions, onSpeciesSelect, onSubraceSelect } = form;

// A card names the first three traits, so only those rows are read, not every trait of every species in the list.
const PREVIEWED = 3;
const previewed = useSpeciesTraits(() =>
  (speciesChoices.value ?? []).map((sp) => ({ features: featureMapOf(traitIdsOf(sp.features).slice(0, PREVIEWED)), subraces: null })),
);
function traitPreview(sp: Species): string {
  return previewed.rowsOf(featureMapOf(traitIdsOf(sp.features).slice(0, PREVIEWED))).map((t) => t.name).join(" · ");
}

// The chosen species' card shows the chosen variant's size and speed.
function shownSize(sp: Species) {
  return effectiveSize(sp, sp.id === f.species_id ? f.subrace : "");
}
function shownWalk(sp: Species) {
  return effectiveSpeed(sp, sp.id === f.species_id ? f.subrace : "")?.walk ?? null;
}
</script>

<style scoped>
@reference "@/assets/main.css";
.field-label {
  @apply block text-label-lg font-semibold text-muted-foreground mb-1;
}
</style>
