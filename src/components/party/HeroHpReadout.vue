<template>
  <div class="flex min-w-0 flex-col" :class="density === 'compact' ? 'gap-1' : 'gap-2'">
    <div class="flex items-center gap-2">
      <span class="min-w-0 flex-1 text-label-lg font-semibold text-muted-foreground">
        <template v-if="density === 'card'">HP </template>
        <span data-hp class="text-sm font-bold" :class="[tone.text, density === 'card' && 'ml-2']">{{ displayHp }}</span>
        <span class="text-muted-foreground font-normal" :title="maxTip"> / {{ displayMaxHp }}</span>
        <span v-if="member.temp_hp > 0" class="ml-1 text-ink-info font-bold">+{{ member.temp_hp }} tmp</span>
        <span
          v-if="member.wildshape_state"
          class="font-normal italic text-elven-green"
          :class="density === 'compact' ? 'block truncate text-caption' : 'ml-1'"
        >({{ member.wildshape_state.beast_name }})</span>
      </span>
      <slot name="end" />
    </div>

    <div class="rounded-full bg-muted overflow-hidden" :class="density === 'compact' ? 'h-1.5' : 'h-2'">
      <div
        class="h-full rounded-full transition-all duration-300"
        :class="tone.bar"
        :style="{ width: `${Math.max(0, Math.min(100, (displayHp / displayMaxHp) * 100))}%` }"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useHeroHpShown } from "@/composables/party/useHeroHp";
import type { PartyMember } from "@/types/party.types";

const { member, density = "card" } = defineProps<{ member: PartyMember; density?: "card" | "compact" }>();

const { displayHp, displayMaxHp, maxTip } = useHeroHpShown(() => member);

/** Red at a quarter or below, amber to half, green above: one answer for the number and its bar. */
function hpTone(current: number, max: number): { text: string; bar: string } {
  const pct = current / max;
  if (current <= 0) return { text: "text-destructive", bar: "bg-destructive" };
  if (pct <= 0.25) return { text: "text-destructive", bar: "bg-tone-danger" };
  if (pct <= 0.5) return { text: "text-ink-caution", bar: "bg-tone-caution" };
  return { text: "text-ink-success", bar: "bg-tone-success" };
}
const tone = computed(() => hpTone(displayHp.value, displayMaxHp.value));
</script>
