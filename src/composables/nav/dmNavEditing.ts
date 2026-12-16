import { ref } from "vue";

/** Whether the DM is editing the sidebar (#1437). Shared by the sidebar, the rail and the fold, so apart from the prefs. */
export const dmNavEditing = ref(false);
