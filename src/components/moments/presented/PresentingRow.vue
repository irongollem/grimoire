<template>
  <div v-if="presented" class="flex items-center gap-1.5 ps-2" data-presenting-row>
    <IconCast class="h-3 w-3 shrink-0 text-primary" aria-hidden="true" />
    <span class="min-w-0 flex-1 truncate text-caption text-muted-foreground" data-presenting-name>Presenting: {{ name ?? "…" }}</span>
    <AppButton variant="ghost" size="inline-xs" label="Stop" :disabled="isPending" data-presenting-stop @click="stop()" />
  </div>
</template>

<script setup lang="ts">
/**
 * "Presenting: Mira Vance, Stop" (#1299), on the DM's session rail: what is on the players' screens is easy to forget
 * once the DM has moved to another page, and a card on a phone stays until its player closes it. Shown whether or not
 * a session is running, because presenting does not need one.
 */
import AppButton from "@/components/common/controls/AppButton.vue";
import { usePresentable } from "@/composables/campaign/usePresentable";
import { usePresented, useStopPresenting } from "@/composables/campaign/usePresentation";
import { IconCast } from "@/lib/icons";

const presented = usePresented();
const { stop, isPending } = useStopPresenting();
// `usePresentable` reads one kind at a time and ignores the rest, so it follows whatever is presented.
const { name } = usePresentable(() => presented.value?.kind ?? "npc", () => presented.value?.id ?? "");
</script>
