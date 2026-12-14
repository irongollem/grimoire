<template>
  <!-- A phone has no room for an empty notice: Attacks belong on its first screen. Hidden, not removed, so the rest
       card in the slot keeps its follow-up dialogs. -->
  <HearthSection title="Waiting for you" :class="rows.length || rest ? undefined : 'max-md:hidden'">
    <template v-if="count" #end>
      <span class="flex items-center gap-1.5 text-label text-muted-foreground">
        <EntityNewDot :is-new="true" size="sm" :title="`${count} waiting`" />
        {{ count }}
      </span>
    </template>

    <!-- What needs more than a row, such as a called rest; it is in the count but not in the list. -->
    <slot name="cards" />

    <ul v-if="rows.length" class="flex flex-col divide-y divide-border/60">
      <li v-for="w in rows" :key="w.key" class="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
        <div class="flex min-w-0 flex-1 flex-col">
          <span class="text-eyebrow text-muted-foreground">{{ w.eyebrow }}</span>
          <span class="truncate text-body font-semibold">{{ w.title }}</span>
          <span v-if="w.detail" class="truncate text-caption text-muted-foreground first-letter:uppercase">{{ w.detail }}</span>
        </div>
        <AppButton v-if="w.to" variant="subtle" size="md" :to="w.to" :label="w.action" class="pointer-coarse:min-h-11" />
        <!-- Quiet, not gilt: the claim itself happens in chat, where the race is. -->
        <AppButton v-else variant="subtle" size="md" :label="w.action" class="pointer-coarse:min-h-11" @click="appUi.openChatAt(w.messageId)" />
      </li>
    </ul>
    <p v-else-if="!rest" class="text-body text-muted-foreground">Nothing waiting for you.</p>
  </HearthSection>
</template>

<script setup lang="ts">
import HearthSection from "./HearthSection.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import EntityNewDot from "@/components/common/entity/EntityNewDot.vue";
import { useHearthWaiting } from "@/composables/player/useHearthWaiting";
import { useAppUiStore } from "@/stores/ui/app";

/**
 * What the table has put in front of this player. Handouts open their page.
 * Loot, chests and offers stay in the chat, where the race to claim them
 * happens, so this only points there: "To the drop", "To the offer". Nothing
 * is ever claimed from the Hearth.
 */
const { startedAt } = defineProps<{ startedAt: string | null }>();

const appUi = useAppUiStore();
const { rows, rest, count } = useHearthWaiting(() => startedAt);
</script>
