import { computed, type ComputedRef } from "vue";
import { useRoute } from "vue-router";
import { useAuthStore } from "@/stores/auth";

/**
 * Who gets Look up (#1437): everyone outside the player portal, and there a player too, whose portal searches only what
 * they may read (`PlayerLookupPanel`). A DM with no campaign yet still finds pages.
 */
export function useCanLookUp(): ComputedRef<boolean> {
  const auth = useAuthStore();
  const route = useRoute();
  return computed(() => !auth.isPlayer || route?.meta.layout === "player");
}
