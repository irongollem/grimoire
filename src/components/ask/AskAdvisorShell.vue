<template>
  <section class="flex flex-col gap-3 border border-border bg-card px-3 py-2.5" :aria-label="title" :data-testid="`ask-advisor-${advisor}`">
    <h3 class="text-label-lg font-semibold text-gold-500">{{ title }}</h3>

    <!-- The live answer: a headline, then the working. It changes as the fields below do. -->
    <div class="flex flex-col gap-1 border border-gold-500/50 bg-gold-500/10 px-3 py-2.5" role="status" aria-live="polite" data-testid="ask-advisor-answer">
      <p class="text-heading-sm font-semibold" data-testid="ask-advisor-headline">{{ headline }}</p>
      <p v-for="(line, i) in working" :key="i" class="text-caption text-foreground/80">{{ line }}</p>
      <slot name="answer" />
    </div>

    <p v-if="applied" class="text-caption font-semibold text-ink-success" role="status" data-testid="ask-advisor-applied">Applied to the form · save it there</p>

    <slot />

    <!-- Apply sits in the foot, full width, only when a page's form is open to take it. A card with a foot of its own (Roll a hoard) fills the `foot` slot, which takes Apply's place. -->
    <div v-if="$slots.foot || applyLabel" class="sticky bottom-0 -mx-3 -mb-2.5 border-t border-border bg-card px-3 py-2.5">
      <slot name="foot">
        <AppButton variant="primary" size="md" class="w-full" :label="applyLabel ?? ''" :disabled="applyDisabled" data-testid="ask-advisor-apply" @click="press" />
      </slot>
    </div>
  </section>
</template>

<script setup lang="ts">
/**
 * The frame every advisor card shares (#1449 round 5, design frame 05): the title, the live answer box on top (a headline
 * and the working under it), the card's fields in the default slot, and one full-width Apply in the foot when the card is
 * bound to an open form (or the card's own `foot` slot instead, for a card whose one action is not an Apply). There is no Roll: the answer is computed as the fields change, costs nothing and asks no model.
 * An advisor card is this shell plus its own fields and its own maths.
 */
import { ref, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useIsMobile } from "@/composables/useBreakpoint";
import { useAskUiStore } from "@/stores/ui/ask";
import type { AdvisorId } from "@/lib/ask/askAdvisor";

const props = defineProps<{
  advisor: AdvisorId;
  title: string;
  headline: string;
  working: string[];
  /** The Apply button's words, or null when no form is open to take it. */
  applyLabel?: string | null;
  applyDisabled?: boolean;
}>();
const emit = defineEmits<{ apply: [] }>();

const ui = useAskUiStore();
const isMobile = useIsMobile();
/** Apply wrote the form: said on the card, which replaces the old fold-out panel's highlight ring. It is stale the moment the answer changes. */
const applied = ref(false);
watch(() => [props.headline, props.working], () => { applied.value = false; });

function press() {
  emit("apply");
  applied.value = true;
  // On a phone the Familiar covers the form, so the DM would see nothing change until they closed it.
  if (isMobile.value) ui.closePanel();
}
</script>
