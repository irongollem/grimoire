import { computed, type ComputedRef } from "vue";
import { useAuthStore } from "@/stores/auth";

/** Who gets Look up (#1437): everyone but a player, whose portal has none. A DM with no campaign yet still finds pages. */
export function useCanLookUp(): ComputedRef<boolean> {
  const auth = useAuthStore();
  return computed(() => !auth.isPlayer);
}
