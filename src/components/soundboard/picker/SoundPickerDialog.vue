<template>
  <AppModal :open="open" size="lg" panel-class="max-h-[92vh]" :label="title" @close="emit('close')">
    <div class="flex min-h-0 flex-col gap-3 p-5" data-testid="sound-picker">
      <div>
        <h2 class="text-heading-sm font-semibold text-foreground">{{ title }}</h2>
        <p class="mt-0.5 text-caption text-muted-foreground">{{ hint }}</p>
      </div>
      <AppInput
        v-model="search"
        type="search"
        size="sm"
        autofocus
        maxlength="60"
        :placeholder="searchPlaceholder"
        :aria-label="searchPlaceholder"
      />

      <ul class="-mx-1 flex min-h-0 flex-col divide-y divide-border overflow-y-auto px-1">
        <slot name="pinned" />
        <li v-if="loading" class="flex justify-center py-6">
          <BannerLoader class="h-10" />
        </li>
        <template v-else>
          <SoundPickerRowItem
            v-for="row in shown"
            :key="row.key"
            :data-testid="`sound-picker-row-${row.key}`"
            :title="row.title"
            :detail="detailFor(row)"
            :icon="row.icon"
            :current="row.key === currentKey"
            :listenable="row.sources.length > 0"
            :playing="audition.playingKey.value === row.key"
            :loading="audition.loadingKey.value === row.key"
            :blocked-reason="blockedFor(row)"
            @listen="audition.toggle(row.key, row.sources)"
            @pick="emit('pick', row.key)"
          />
          <li v-if="matches.length === 0 && search.trim() !== ''" class="py-6 text-center text-body text-muted-foreground">
            Nothing matches that search.
          </li>
          <li v-if="matches.length > MAX_ROWS" class="py-3 text-center text-caption text-muted-foreground">
            Showing {{ MAX_ROWS }} of {{ matches.length }}. Refine the search to see the rest.
          </li>
        </template>
      </ul>

      <div class="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <slot name="footer" />
        <AppButton class="ml-auto" variant="outline" size="sm" label="Close" @click="emit('close')" />
      </div>
    </div>
  </AppModal>
</template>

<script setup lang="ts">
/**
 * The list behind a sound field: every choice as a row that can be listened to
 * before it is taken. It knows nothing about what is being chosen; the caller
 * builds the rows. The search is the dialog's own and starts clear each time.
 */
import { computed, ref, watch } from "vue";
import BannerLoader from "@/components/brand/BannerLoader.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import SoundPickerRowItem from "@/components/soundboard/picker/SoundPickerRowItem.vue";
import { useSoundAudition } from "@/composables/soundboard/useSoundAudition";
import type { SoundPickerRow } from "@/lib/audio/soundPickerRows";
import { rankEntries } from "@/lib/audio/soundSearch";

const MAX_ROWS = 100;

const { open, title, hint, rows, currentKey, searchPlaceholder, loading = false } = defineProps<{
  open: boolean;
  title: string;
  hint: string;
  rows: readonly SoundPickerRow[];
  currentKey: string | null;
  searchPlaceholder: string;
  loading?: boolean;
}>();
const emit = defineEmits<{ pick: [key: string]; close: []; "update:search": [search: string] }>();

const audition = useSoundAudition();
const search = ref("");

watch(search, (value) => emit("update:search", value));
watch(
  () => open,
  (isOpen) => {
    if (isOpen) search.value = "";
    else audition.stop();
  },
);

const matches = computed(() => {
  const ranked = rankEntries(search.value, rows, (row) => ({ name: row.title, secondary: row.detail }));
  return [...ranked.filter((r) => r.key === currentKey), ...ranked.filter((r) => r.key !== currentKey)];
});
const shown = computed(() => matches.value.slice(0, MAX_ROWS));

function detailFor(row: SoundPickerRow): string {
  const name = audition.playingName.value;
  const several = row.sources.length > 1;
  return several && name !== null && audition.playingKey.value === row.key ? `Playing: ${name}` : row.detail;
}

/** Only when every source of the row is known to have nothing to play. */
function blockedFor(row: SoundPickerRow): string | null {
  const reasons = row.sources.map((source) => audition.blockedReason(source));
  return reasons.every((reason) => reason !== null) && reasons.length > 0 ? reasons[0] : null;
}
</script>
