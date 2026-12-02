<template>
  <div v-if="card" class="absolute inset-0 z-10 flex items-center justify-center bg-black/90 p-[6%]" data-testid="table-presented">
    <section class="torn hearth-card flex max-h-full w-full max-w-6xl gap-12 overflow-hidden rounded-lg p-9" :aria-label="card.name">
      <div v-if="card.portrait" class="aspect-4/5 w-5/12 shrink-0 overflow-hidden rounded-sm border border-border bg-muted">
        <FocalImage :src="card.portrait" :alt="card.name" format="portrait" :focal-point="card.focalPoint" :placeholder="placeholderUrl(card.kind === 'npc' ? 'npc' : 'location')" />
      </div>
      <div class="flex min-w-0 flex-1 flex-col justify-center">
        <h1 class="font-display text-[clamp(2.5rem,5vw,4.5rem)] leading-tight text-foreground" data-testid="table-presented-name">{{ card.name }}</h1>
        <p v-if="card.line" class="mt-2 text-[clamp(1.25rem,2.2vw,1.75rem)] italic text-muted-foreground">{{ card.line }}</p>
        <div v-if="card.description" class="mt-7 h-0.5 w-[7.5rem] bg-primary" aria-hidden="true" />
        <RichTextViewer v-if="card.description" :content="card.description" class="mt-7 text-[clamp(1.125rem,2vw,1.625rem)]" />
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
/**
 * The DM's presentation on the Table screen (#1299): a person, a place, a handout or a notice board the whole party
 * may see, over whatever the screen shows, until the DM stops. Only when the campaign sends presentations here. A
 * running fight is decided by `MapTableView` and never reaches this. Reads only; the DM's window owns the write.
 */
import FocalImage from "@/components/common/media/FocalImage.vue";
import RichTextViewer from "@/components/common/richtext/RichTextViewer.vue";
import { useTablePresentation } from "@/components/table/useTablePresentation";
import { placeholderUrl } from "@/lib/placeholderFocalPoints";

const card = useTablePresentation();
</script>
