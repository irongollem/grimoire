<template>
  <div class="flex flex-col gap-4">
    <!-- Patterns: the name shapes this culture builds. -->
    <div class="flex flex-col gap-1.5">
      <h3 class="text-eyebrow font-semibold text-muted-foreground">Patterns</h3>
      <div class="flex flex-wrap gap-2" role="group" aria-label="Patterns">
        <template v-for="p in CULTURE_PATTERNS" :key="p.id">
          <!-- A library culture's pattern, not a control: the button's own look, as a span that takes no press. -->
          <AppButton
            v-if="readonly && patterns.includes(p.id)"
            as="span"
            variant="subtle"
            size="sm"
            shape="pill"
            surface="card"
            :label="p.label"
            data-testid="culture-pattern-chip"
          />
          <AppButton
            v-else-if="!readonly"
            variant="subtle"
            size="sm"
            shape="pill"
            surface="card"
            :active="patterns.includes(p.id)"
            :label="p.label"
            :aria-pressed="patterns.includes(p.id)"
            @click="press(p.id)"
          />
        </template>
      </div>
      <p v-if="refusal" class="text-caption font-semibold text-destructive" role="alert">{{ refusal }}</p>
      <p v-if="unbuildable.length" class="text-caption italic text-muted-foreground">
        {{ unbuildable.length === 1 ? "A pattern is" : "Some patterns are" }} on but cannot be built yet: they need at least one start and one end.
      </p>
    </div>

    <div
      class="grid grid-cols-1 gap-4 md:grid-cols-2"
      :class="defaults.length ? 'xl:grid-cols-[1fr_1fr_14rem]' : ''"
    >
      <CulturePartsColumn v-model="parts" which="start" :readonly="readonly" />
      <CulturePartsColumn v-model="parts" which="end" :readonly="readonly" />

      <!-- Defaults: where this culture is what a human gets, by biome and era. Only a library culture is named by the grid. -->
      <aside
        v-if="defaults.length"
        class="self-start rounded-lg border border-border bg-card p-3 md:col-span-2 xl:col-span-1"
        aria-label="Defaults"
      >
        <h4 class="text-eyebrow font-semibold text-muted-foreground">Defaults</h4>
        <p class="mb-1.5 text-caption text-muted-foreground">Biome · Era → Culture</p>
        <ul class="flex flex-col divide-y divide-border">
          <li v-for="row in defaults" :key="row" class="py-1.5 text-body text-foreground">
            {{ row }} <span class="font-bold">→ {{ cultureName }}</span>
          </li>
        </ul>
      </aside>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * A name culture, edited as parts (#1449, frame 12): the Patterns it builds, a Starts and an Ends column, and a Defaults card.
 * A culture is a roll table whose entries are the parts. `readonly` draws the same thing for a library culture.
 */
import { computed, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import CulturePartsColumn from "@/components/dungeon-features/CulturePartsColumn.vue";
import {
  CULTURE_PATTERNS,
  LAST_PATTERN_NOTE,
  defaultRows,
  togglePattern,
  unbuildablePatterns,
} from "@/lib/dungeon-features/cultureEditor";
import type { NamePatternId } from "@/lib/names/types";
import type { RollTableEntry } from "@/types/rollTable.types";

const { cultureId, cultureName, readonly = false } = defineProps<{
  /** The table's id: a library culture's id is what the default grid names. */
  cultureId: string;
  cultureName: string;
  readonly?: boolean;
}>();
const patterns = defineModel<string[]>("patterns", { required: true });
const parts = defineModel<RollTableEntry[]>("entries", { required: true });

const refusal = ref<string | null>(null);

function press(id: NamePatternId) {
  const next = togglePattern(patterns.value, id);
  refusal.value = next.refused ? LAST_PATTERN_NOTE : null;
  if (!next.refused) patterns.value = next.patterns;
}

const defaults = computed(() => defaultRows(cultureId));
const unbuildable = computed(() => (readonly ? [] : unbuildablePatterns(patterns.value, parts.value)));
</script>
