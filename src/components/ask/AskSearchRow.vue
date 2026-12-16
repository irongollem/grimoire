<template>
  <AppButton
    variant="menu"
    size="body"
    block
    class="w-full gap-3 border-t border-border text-left"
    :class="[touch ? 'min-h-11' : '', focused ? 'bg-secondary/60' : '']"
    data-testid="ask-search-row"
    @click="emit('ask')"
  >
    <IconAsk class="size-4 shrink-0 text-primary" />
    <span class="min-w-0 flex-1 truncate">{{ query.trim() ? `Ask the Familiar about “${query.trim()}”` : "Ask the Familiar" }}</span>
    <span class="shrink-0 text-caption text-muted-foreground">opens Familiar</span>
    <KeyCap v-if="!touch && query.trim()">{{ combo }}</KeyCap>
  </AppButton>
</template>

<script setup lang="ts">
/**
 * The last row of Look up: the typed words (two or more characters) put to Grimoire instead, or with none, just opening the Familiar. The key cap is
 * the way in from the keyboard without walking down to it.
 */
import { IconAsk } from "@/lib/icons";
import { formatCombo, isMacPlatform } from "@/lib/hotkeys";
import AppButton from "@/components/common/controls/AppButton.vue";
import KeyCap from "@/components/common/controls/KeyCap.vue";

const { query, touch = false, focused = false } = defineProps<{
  query: string;
  /** The phone sheet: a finger-sized row and no key cap. */
  touch?: boolean;
  /** The arrow keys are on this row. */
  focused?: boolean;
}>();
const emit = defineEmits<{ ask: [] }>();

const combo = formatCombo("mod+enter", isMacPlatform());
</script>
