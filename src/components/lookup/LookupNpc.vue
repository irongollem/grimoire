<template>
  <LookupShell
    :kind-line="kindLine"
    :title="title"
    :to="lookupPageRoute(subject)"
    :loading="!preview && isLoading"
    :missing="failed ? 'This NPC could not be loaded.' : preview ? null : 'This NPC could not be found.'"
    @back="emit('back')"
    @navigate="emit('navigate')"
  >
    <template v-if="preview">
      <PortraitOnRequest v-if="lowArt" :src="portrait" :alt="title" class="self-start" />
      <div v-else class="aspect-3/4 w-32 overflow-hidden rounded-lg">
        <FocalImage
          record
          :src="portrait"
          :focal-point="getNpcDisplayFocalPoint(preview)"
          format="portrait"
          :lightbox="true"
          :placeholder="placeholderUrl('npc')"
          :alt="title"
          ai-badge="right"
        />
      </div>
      <NpcLoreSections :full="npc" />
      <NpcStatBlockSections v-if="preview.stat_block" :stat-block="preview.stat_block" :name="preview.name" />
    </template>
  </LookupShell>
</template>

<script setup lang="ts">
/** An NPC's lore and numbers. Its sheets carry the DM's notes, tabs and controls, so the reader takes only their reading parts. */
import { computed, defineAsyncComponent } from "vue";
import FocalImage from "@/components/common/media/FocalImage.vue";
import PortraitOnRequest from "@/components/common/media/PortraitOnRequest.vue";
import LookupShell from "@/components/lookup/LookupShell.vue";
import { lookupSheetLoading } from "@/components/lookup/lookupSheetLoading";
import NpcLoreSections from "@/components/npcs/NpcLoreSections.vue";
import { useNpcOpening } from "@/composables/npcs/useNpcs";
import { useLowArt } from "@/composables/useLowArt";
import { getNpcDisplayFocalPoint, getNpcDisplayName, getNpcDisplayPortrait } from "@/lib/npcDisplay";
import { placeholderUrl } from "@/lib/placeholderFocalPoints";
import { LOOKUP_KIND_LABELS, lookupPageRoute, type LookupSubject } from "@/lib/search/lookupSubject";

const NpcStatBlockSections = defineAsyncComponent({ loader: () => import("@/components/npcs/NpcStatBlockSections.vue"), loadingComponent: lookupSheetLoading });

const { subject } = defineProps<{ subject: Extract<LookupSubject, { id: string }> }>();
const emit = defineEmits<{ back: []; navigate: [] }>();

const { npc, preview, isLoading, failed } = useNpcOpening(computed(() => subject.id));
const { lowArt } = useLowArt();

const portrait = computed(() => (preview.value ? getNpcDisplayPortrait(preview.value) : null));
const title = computed(() => (preview.value ? (getNpcDisplayName(preview.value) ?? "???") : (subject.name ?? LOOKUP_KIND_LABELS.npc)));
const kindLine = computed(() => [LOOKUP_KIND_LABELS.npc, preview.value?.race, preview.value?.occupation].filter(Boolean).join(" · "));
</script>
