<template>
  <!-- The host is not clipped: the AI-art label sits on its corner, outside the round crop, so it is never cut off. -->
  <span class="portrait-host" :class="sizeClass">
    <span
      class="portrait"
      :style="{ borderColor: ringColor }"
      data-testid="combatant-portrait"
    >
      <FocalImage
        :src="portrait.src"
        :placeholder="placeholder"
        :alt="portrait.alt"
        :focal-point="portrait.focalPoint"
        format="token"
        :lightbox="lightbox"
      />
    </span>
    <AiImageBadge v-if="aiBadge && artShown" :src="portrait.src" :corner="aiBadge" />
  </span>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AiImageBadge from "@/components/common/ai/AiImageBadge.vue";
import FocalImage from "@/components/common/media/FocalImage.vue";
import { useHideAiArt } from "@/composables/ai/useHideAiArt";
import { useFormPortraits } from "@/composables/party/useFormPortraits";
import { useRunnerCombatant } from "@/composables/encounters/useRunnerCombatant";
import { placeholderUrl } from "@/lib/placeholderFocalPoints";
import { placeholderKind } from "@/lib/wildshapePortrait";
import { DEFAULT_FACTIONS, type FactionColor, type RunCombatant } from "@/types/encounter.types";
import { DEFAULT_TOKEN_RING_COLOR } from "@/lib/tokenRenderer";

/**
 * One round portrait for every surface that draws a combatant: the faction's
 * colour as its ring, a Wild Shape form's beast instead of the character, and
 * the picture cropped to the face by its focal point. Hide AI art is applied
 * inside FocalImage (a hidden picture falls back to the kind's placeholder (character, NPC or monster)), so it is
 * not asked twice here. `lightbox` opens the full picture on click.
 */
const { combatant, factions, size = "md", lightbox = false, aiBadge } = defineProps<{
  combatant: RunCombatant;
  factions: readonly FactionColor[];
  size?: "sm" | "md" | "lg";
  lightbox?: boolean;
  /** The AI-art label the picture carries (AI Act): a head that shows the picture large passes a corner. */
  aiBadge?: "left" | "right";
}>();

const { wildshape } = useRunnerCombatant(() => combatant);
const portraitOf = useFormPortraits(() => [wildshape.value]);
const portrait = computed(() => portraitOf(combatant, wildshape.value));
const placeholder = computed(() => placeholderUrl(placeholderKind(combatant, portrait.value)));

// A picture the viewer hides is not drawn, so its label goes with it (FocalImage applies the same rule inside the crop).
const { artState } = useHideAiArt();
const artShown = computed(() => artState(portrait.value.src) === "show");

const ringColor = computed(() => {
  const list = factions.length ? factions : DEFAULT_FACTIONS;
  return list.find((f) => f.id === combatant.faction_id)?.color ?? DEFAULT_TOKEN_RING_COLOR;
});
const sizeClass = computed(() => ({ sm: "size-8", md: "size-10", lg: "size-16" })[size]);
</script>

<style scoped>
@reference "@/assets/main.css";

.portrait-host {
  @apply relative inline-flex aspect-square shrink-0;
}
.portrait {
  @apply relative inline-flex size-full items-center justify-center overflow-hidden rounded-full border-2 bg-secondary;
}
</style>
