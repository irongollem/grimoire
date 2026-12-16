<template>
  <!-- One line, not a card: what the books are for is said in the picker (#1437 y6). -->
  <section data-tour="player-books" class="flex flex-wrap items-center gap-x-2 gap-y-1">
    <p class="text-body text-muted-foreground">
      Your books: <span class="text-foreground" data-testid="books-summary">{{ summary }}</span>
    </p>
    <PlayerBooksPicker>
      <template #trigger="{ open, toggle }">
        <AppButton
          variant="link"
          size="sm"
          class="pointer-coarse:min-h-11"
          :active="open"
          label="Choose books"
          @click="toggle"
        />
      </template>
    </PlayerBooksPicker>
  </section>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import PlayerBooksPicker from "@/components/player/PlayerBooksPicker.vue";
import { useUserEnabledSources } from "@/composables/library/useEnabledSources";
import { useSourceTitles } from "@/composables/library/useSourceTitles";

/** How many added books the line names before it counts the rest. */
const NAMED = 3;

const { data: userBooks } = useUserEnabledSources();
const { labelFor } = useSourceTitles();

// Absent rows mean "still loading", not "none": say nothing rather than "SRDs only".
const summary = computed(() => {
  const rows = userBooks.value;
  if (rows === undefined) return "";
  if (rows.length === 0) return "SRDs only";
  const names = rows.flatMap((r) => labelFor(r.source_slug, r.source_title) ?? []).slice(0, NAMED);
  const more = rows.length - names.length;
  const listed = ["SRDs", ...names].join(", ");
  return more > 0 ? `${listed} and ${more} more` : listed;
});
</script>
