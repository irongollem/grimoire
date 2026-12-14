import { ref, type Ref } from "vue";

// Module-level singleton, like useConfirm: one dialog, mounted once in App.vue,
// opened from any generator. Holds the credits the blocked action needed.
//
// A module of its own so the dialog shell in App.vue, mounted for every
// signed-in user on every page, can read the open state without importing
// `useOutOfCredits`, whose credit queries and AI-use notice gate (#1437 l5)
// belong where AI is used, not in the boot chunk.
export const outOfCreditsState = ref<number | null>(null);

/** Read-only view of the open state for App.vue's dialog shell. */
export const outOfCreditsNeeded: Readonly<Ref<number | null>> = outOfCreditsState;
