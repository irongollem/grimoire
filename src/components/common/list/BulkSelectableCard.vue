<template>
  <slot v-if="!selecting" />
  <div v-else class="relative" :class="ledger ? LEDGER_GUTTER : undefined" @click.capture.prevent.stop="emit('toggle')">
    <slot />
    <div
      :class="[ledger ? LEDGER_CHIP : [CARD_OVERLAY_SCRIM, ICON_TOUCH_TARGET, CORNER[corner], 'rounded-full'], 'absolute z-10 flex items-center justify-center']"
    >
      <AppCheckbox :model-value="selected" aria-label="Select for bulk actions" />
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * Selection wrapper for a grid card (#875). Not merged into the card
 * components themselves so any list can opt a card into bulk selection
 * without touching its markup.
 *
 * `selecting === false` renders the default slot alone — no wrapping element,
 * no listener of any kind — so the card's own navigation (a RouterLink, a
 * click-to-open handler) behaves exactly as if this wrapper did not exist.
 *
 * `selecting === true` adds a capturing click interceptor on the wrapper:
 * `.prevent` stops the click's default action, which is what would otherwise
 * toggle the checkbox's own `checked` state and fire its `change` event, so a
 * click anywhere in the card — including directly on the checkbox — emits
 * `toggle` exactly once rather than twice. `.stop` keeps the card's own click
 * handlers (navigation) from ever seeing the event while selecting is on.
 *
 * The corner chip reuses the existing card-overlay idiom
 * (`CARD_OVERLAY_SCRIM` + `ICON_TOUCH_TARGET` from `appButtonVariants.ts`)
 * rather than inventing a new one — the same recipe `NpcGridCard`/
 * `RevealControl` use for a corner action, sized for touch below `md`.
 *
 * `corner` exists because the card under this wrapper already owns its own
 * corners and they differ per list: `EntityGridCard` puts its rarity badge at
 * `top-2 right-2` (`EntityGridCard.vue:55`), so a chip there covered 9-15px of
 * "Very Rare"/"Legendary" on every Vault card; a monster card instead carries
 * its reveal control top-left. The caller names the corner its own card leaves
 * free — measured, per the overlay-chip rule, not guessed.
 *
 * Inside a ledger (`EntityCollection`'s one-line rows) a line has no free corner,
 * so `corner` is set aside: a bare checkbox is centred at the right end, and below lg
 * (where the line folds in two and its text runs to the edge) the row makes room
 * for it. Detected here, so no list has to say which way it is drawn.
 */
import { computed, inject } from "vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import { LEDGER_TEMPLATE_KEY } from "@/components/common/list/ledger";
import { CARD_OVERLAY_SCRIM, ICON_TOUCH_TARGET } from "@/components/common/controls/appButtonVariants";

const { selected, selecting, corner = "top-left" } = defineProps<{
  selected: boolean;
  selecting: boolean;
  /** Which corner of the card the checkbox chip sits in. Name the one this
   *  list's card leaves free. */
  corner?: keyof typeof CORNER;
}>();

// Static strings: Tailwind only emits classes it can read.
const CORNER = {
  "top-left": "top-2 left-2",
  "top-right": "top-2 right-2",
  "bottom-left": "bottom-2 left-2",
  "bottom-right": "bottom-2 right-2",
} as const;

// A bare checkbox over the chevron: the whole line toggles, so the chip needs no
// touch target of its own, and a 44 px scrim would spill into the next lines.
const LEDGER_CHIP = "top-1/2 right-3 -translate-y-1/2 bg-card p-1";
// Padding on the row itself, so its dotted rule and hover still run the full width.
const LEDGER_GUTTER = "max-lg:[&>*:first-child]:pr-12";

// Non-null only while the list around this card is drawn as a ledger.
const template = inject(LEDGER_TEMPLATE_KEY, null);
const ledger = computed(() => !!template?.value);

const emit = defineEmits<{ toggle: [] }>();
</script>
