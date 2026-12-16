import { computed } from "vue";
import { useCampaignPresence } from "@/composables/campaign/useCampaignPresence";
import { useAuthStore } from "@/stores/auth";

/** How many other accounts are at the table, counting a second tab or device once. */
export function useOnlineOthers() {
  const { onlineUsers } = useCampaignPresence();
  const auth = useAuthStore();
  return computed(() => new Set(onlineUsers.value.map((u) => u.user_id).filter((id) => id !== auth.user?.id)).size);
}
