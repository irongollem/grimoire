<template>
  <div class="flex flex-col gap-1.5 rounded-md border border-border bg-card px-3 py-2">
    <div class="flex items-center gap-2">
      <slot name="badge" />
      <RouterLink
        :to="to"
        class="min-w-0 flex-1 text-caption font-semibold text-foreground transition-colors hover:text-primary"
        :class="wrap ? 'wrap-break-word' : 'truncate'"
      >{{ name }}</RouterLink>
      <slot name="actions" />
    </div>
    <slot />
  </div>
</template>

<script setup lang="ts">
/**
 * One row in a location's "what is here" list: a card, a badge, a link to the
 * thing, whatever controls that list needs, and a body underneath.
 *
 * `EntityPlacements` and `LocationPlacements` each grew their own copy of this
 * card — identical wrapper, identical link recipe — because each was written as
 * "the reverse of" the other and said so in its own docstring. Two deliberate
 * echoes is the case the granularity rule names, so the chrome lives here and
 * the two keep only what actually differs: the
 * badge, the actions, and what hangs below the title.
 *
 * Deliberately *not* also owning the note field or the remove button. A row that tried to own the body would need a prop per variation — the
 * shape this component exists to avoid. Slots keep the difference at the call
 * site where it is readable.
 */
import { RouterLink } from "vue-router";
import type { RouteLocationRaw } from "vue-router";

defineProps<{
  /** Where the title links — the placed entity, or the room on the far side. */
  to: RouteLocationRaw;
  /** The title itself. Callers resolve their own "???" for a missing name. */
  name: string;
  /** Set where the title is a phrase that must be read whole (a way leading outside, into a named place). */
  wrap?: boolean;
}>();
</script>
