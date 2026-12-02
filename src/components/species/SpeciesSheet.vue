<template>
  <div class="flex flex-col gap-5 max-w-2xl">
    <!-- Action bar (owned species only — srd rows are read-only, the Clone
         action for those lives in the page header instead) -->
    <div v-if="!props.isShared" class="flex items-center justify-end gap-2">
      <AppButton variant="destructive" size="md" :icon="IconDelete" label="Delete" @click="handleDelete" />
      <AppButton
        variant="primary"
        size="md"
        :icon="IconEdit"
        label="Edit"
        @click="router.push({ query: { ...route.query, edit: 'true' } })"
      />
    </div>
    <p v-else class="text-caption text-muted-foreground italic text-right">
      {{ sourceName ? `From ${sourceName}, read only.` : "Read only." }}
    </p>

    <!-- Identity card: two-column layout -->
    <div class="rounded-lg border border-border bg-card overflow-hidden">
      <div class="p-4 flex gap-4">
        <SheetThumb
          :src="species.image_url"
          :alt="species.name"
          :focal-point="species.focal_point ?? null"
          :placeholder="placeholderUrl('species')"
        />
        <!-- Info column -->
        <div class="flex-1 flex flex-col gap-2">
          <h1 class="text-heading-lg font-bold text-foreground leading-tight">{{ species.name }}</h1>
          <div class="flex flex-wrap gap-1.5">
            <span
              v-if="species.size"
              class="text-label bg-primary/10 text-primary rounded px-2 py-0.5 capitalize"
            >{{ species.size }}</span>
            <span
              v-else-if="sizeFromSubrace"
              class="text-label bg-primary/10 text-primary rounded px-2 py-0.5"
            >Size by subrace</span>
            <SourceBadge :source="species.source" />
            <PortraitOnRequest v-if="lowArt" :src="species.image_url" :alt="species.name" />
          </div>
          <div v-if="speedPills.length || speedFromSubrace" class="flex flex-wrap gap-1">
            <span
              v-if="speedFromSubrace"
              class="text-label bg-muted/40 text-muted-foreground rounded px-2 py-0.5"
            >Speed by subrace</span>
            <span
              v-for="pill in speedPills"
              :key="pill"
              class="text-label bg-muted/40 text-muted-foreground rounded px-2 py-0.5"
            >{{ pill }}</span>
          </div>
          <p v-if="asiText" class="text-body text-muted-foreground">{{ asiText }}</p>
          <div v-if="species.languages?.length" class="flex flex-wrap gap-1 mt-0.5">
            <span class="text-label text-muted-foreground self-center">Lang:</span>
            <span
              v-for="lang in species.languages"
              :key="lang"
              class="text-label bg-muted/40 text-muted-foreground rounded px-2 py-0.5"
            >{{ lang }}</span>
          </div>
        </div>
      </div>
      <!-- Tags row -->
      <div v-if="species.tags?.length" class="px-4 pb-3 flex flex-wrap gap-1">
        <span
          v-for="tag in species.tags"
          :key="tag"
          class="text-label bg-muted/40 text-muted-foreground rounded px-2 py-0.5"
        >{{ tag }}</span>
      </div>
    </div>

    <!-- Description card -->
    <div v-if="hasDescription" class="rounded-lg border border-border bg-card overflow-hidden">
      <div class="px-3 py-2 border-b border-border bg-muted/20">
        <span class="text-label-lg font-semibold text-muted-foreground">Description</span>
      </div>
      <div class="p-4">
        <RichTextViewer :content="species.description" />
      </div>
    </div>

    <!-- Traits card -->
    <div v-if="speciesTraits.length" class="rounded-lg border border-border bg-card overflow-hidden">
      <div class="px-3 py-2 border-b border-border bg-muted/20">
        <span class="text-label-lg font-semibold text-muted-foreground">Racial Traits</span>
      </div>
      <div class="p-4 flex flex-col gap-3">
        <div v-for="trait in speciesTraits" :key="trait.id">
          <span class="inline-block text-label font-semibold bg-primary/10 text-primary rounded px-2 py-0.5 mb-1">
            {{ trait.name }}
          </span>
          <span v-if="levelOf(species.features, trait.id) > 1" class="ml-1 text-caption text-muted-foreground">Level {{ levelOf(species.features, trait.id) }}</span>
          <RichTextViewer :content="trait.description" class="text-body" />
          <MechanicsSummary v-if="trait.mechanics.grants?.spells?.length" :mechanics="trait.mechanics" class="mt-1" />
        </div>
      </div>
    </div>

    <!-- Subraces card -->
    <div v-if="species.subraces?.length" class="rounded-lg border border-border bg-card overflow-hidden">
      <div class="px-3 py-2 border-b border-border bg-muted/20">
        <span class="text-label-lg font-semibold text-muted-foreground">Subraces</span>
      </div>
      <div class="p-4 flex flex-col gap-5">
        <div v-for="sub in species.subraces" :key="sub.name">
          <h3 class="text-heading-sm font-bold text-foreground mb-1">{{ sub.name }}</h3>
          <p v-if="asiToString(sub.ability_score_increases ?? null)" class="text-body text-muted-foreground mb-2">
            {{ asiToString(sub.ability_score_increases ?? null) }}
          </p>
          <div v-if="subraceStatPills(sub).length" class="flex flex-wrap gap-1 mb-2">
            <span
              v-for="pill in subraceStatPills(sub)"
              :key="pill"
              class="text-label bg-muted/40 text-muted-foreground rounded px-2 py-0.5"
            >{{ pill }}</span>
          </div>
          <RichTextViewer v-if="sub.description" :content="sub.description" class="mb-2" />
          <div v-if="rowsOf(sub.features).length" class="flex flex-col gap-2 pl-3 border-l border-border">
            <div v-for="trait in rowsOf(sub.features)" :key="trait.id">
              <span class="inline-block text-label font-semibold bg-muted/40 text-muted-foreground rounded px-2 py-0.5 mb-0.5">
                {{ trait.name }}
              </span>
              <span v-if="levelOf(sub.features, trait.id) > 1" class="ml-1 text-caption text-muted-foreground">Level {{ levelOf(sub.features, trait.id) }}</span>
              <RichTextViewer :content="trait.description" class="text-body" />
              <MechanicsSummary v-if="trait.mechanics.grants?.spells?.length" :mechanics="trait.mechanics" class="mt-1" />
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import SheetThumb from "@/components/common/entity/SheetThumb.vue";
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import { IconDelete, IconEdit } from '@/lib/icons';
import { useConfirm } from "@/composables/useConfirm";
import { useDeleteSpecies } from "@/composables/rules/useSpecies";
import { useSpeciesTraits } from "@/composables/features/useSpeciesGrants";
import type { Species } from "@/types/species.types";
import { asiToString, speciesSizeFromSubrace, speedLabels, subraceStatPills, walkSpeedFromSubrace } from "@/rules/speciesStats";
import PortraitOnRequest from "@/components/common/media/PortraitOnRequest.vue";
import { useLowArt } from "@/composables/useLowArt";
import MechanicsSummary from "@/components/features/mechanics/MechanicsSummary.vue";
import { traitLevelsOf } from "@/rules/speciesTraits";
import RichTextViewer from "@/components/common/richtext/RichTextViewer.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import SourceBadge from "@/components/common/entity/SourceBadge.vue";
import { useSourceTitles } from "@/composables/library/useSourceTitles";
import { placeholderUrl } from "@/lib/placeholderFocalPoints";

const props = defineProps<{ species: Species; isShared?: boolean }>();

const { rowsOf } = useSpeciesTraits(() => [props.species]);
const speciesTraits = computed(() => rowsOf(props.species.features));
/** The level a trait is gained at, 1 when the map does not say. */
function levelOf(map: Species["features"], id: string): number {
  return traitLevelsOf(map).get(id) ?? 1;
}

const { labelFor } = useSourceTitles();
const { lowArt } = useLowArt();
const sourceName = computed(() => labelFor(props.species.source));
const route = useRoute();
const router = useRouter();
const { confirm } = useConfirm();
const deleteMut = useDeleteSpecies();

function hasContent(field: string | null | undefined): boolean {
  if (!field) return false;
  try {
    const doc = JSON.parse(field);
    const texts: string[] = [];
    function walk(n: { text?: string; content?: unknown[] }) {
      if (n.text) texts.push(n.text);
      (n.content as typeof n[] | undefined)?.forEach(walk);
    }
    walk(doc);
    return texts.join("").trim().length > 0;
  } catch {
    return String(field).trim().length > 0;
  }
}

const hasDescription = computed(() => hasContent(props.species.description));

const speedPills = computed(() => speedLabels(props.species.speed));

// A species can leave size or walking speed wholly to the subrace (darakhul,
// gearforged); the parent alone would read blank.
const sizeFromSubrace = computed(() => speciesSizeFromSubrace(props.species));
const speedFromSubrace = computed(() => walkSpeedFromSubrace(props.species));

const asiText = computed(() => asiToString(props.species.ability_score_increases));

async function handleDelete() {
  const ok = await confirm(`Delete "${props.species.name}"? This cannot be undone.`, {
    title: "Delete Species",
    confirmLabel: "Delete",
    danger: true,
  });
  if (!ok) return;
  router.push("/species");
  await deleteMut.mutateAsync(props.species);
}
</script>
