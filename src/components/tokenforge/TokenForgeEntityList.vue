<template>
  <div class="flex flex-col gap-1.5 max-h-[70vh] overflow-y-auto pr-1">

    <!-- Custom entry form -->
    <template v-if="sourceTab === 'custom'">
      <div class="rounded-lg border border-dashed border-border bg-card p-3 flex flex-col gap-2">
        <input
          :value="customName"
          placeholder="Name…"
          class="w-full bg-transparent border-b border-border px-1 py-1 text-heading-sm font-bold text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-primary transition-colors"
          @input="emit('update:customName', ($event.target as HTMLInputElement).value)"
        />
        <label class="inline-flex items-center gap-2 cursor-pointer text-label-lg text-muted-foreground hover:text-foreground transition-colors">
          <IconUpload class="h-3 w-3 shrink-0" />
          {{ customImageUrl ? 'Change image' : 'Upload image (optional)' }}
          <input type="file" accept="image/*" class="sr-only" @change="emit('custom-image-pick', $event)" />
        </label>
        <AppButton
          variant="link"
          size="inline"
          label="Use → Token Preview"
          :disabled="!customName.trim()"
          @click="emit('apply-custom')"
        />
      </div>
    </template>

    <!-- Entity list -->
    <button
      v-for="e in entities"
      :key="e.id"
      type="button"
      class="flex items-center gap-3 px-3 py-2.5 rounded-lg border transition-colors text-left w-full"
      :class="selectedId === e.id
        ? 'border-primary bg-primary/8 shadow-sm'
        : 'border-border bg-card hover:border-primary/30'"
      @click="emit('select', e)"
    >
      <!-- Portrait thumb -->
      <div
        class="h-9 w-9 rounded-full shrink-0 overflow-hidden border border-border flex items-center justify-center text-label-lg font-bold"
        :style="{ background: `linear-gradient(135deg, ${e.bgGradient[0]}, ${e.bgGradient[1]})` }"
      >
        <FocalImage v-if="shownArt(e.imageUrl)" :src="e.imageUrl" format="token" />
        <!-- No picture but a cutout (#917): show the whole figure, as the token will. -->
        <img v-else-if="shownArt(cutoutUrlById?.get(e.id))" :src="shownArt(cutoutUrlById?.get(e.id))!" alt="" class="h-full w-full object-contain" />
        <span v-else class="text-white/60">{{ e.name.charAt(0).toUpperCase() }}</span>
      </div>
      <div class="flex-1 min-w-0">
        <p class="text-heading-xs font-semibold text-foreground truncate">{{ e.name }}</p>
        <p class="text-caption text-muted-foreground truncate">{{ e.subtitle }}</p>
      </div>
      <span v-if="!e.imageUrl && !cutoutUrlById?.get(e.id)" class="text-label text-muted-foreground/40 shrink-0">No art</span>
    </button>

    <p v-if="entities.length === 0 && sourceTab !== 'custom'" class="text-body text-muted-foreground italic px-2 py-4">
      No {{ emptyLabel }} yet.
    </p>
  </div>
</template>

<script setup lang="ts">
import { useHideAiArt } from "@/composables/ai/useHideAiArt";
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconUpload } from "@/lib/icons";
import FocalImage from "@/components/common/media/FocalImage.vue";
import type { TokenEntity } from "@/lib/tokenRenderer";

const {
  sourceTab,
  entities,
  selectedId,
  customName,
  customImageUrl,
  emptyLabel,
  cutoutUrlById,
} = defineProps<{
  sourceTab: string;
  entities: TokenEntity[];
  selectedId: string | null | undefined;
  customName: string;
  customImageUrl: string | null;
  emptyLabel: string;
  /** Entity id to its cutout (#917), so an entity with only a cutout still
   *  shows its art here rather than "No art". */
  cutoutUrlById?: ReadonlyMap<string, string>;
}>();

const { shownArt } = useHideAiArt();

const emit = defineEmits<{
  select: [entity: TokenEntity];
  'update:customName': [value: string];
  'custom-image-pick': [event: Event];
  'apply-custom': [];
}>();
</script>
