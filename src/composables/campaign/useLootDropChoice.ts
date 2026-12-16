import { computed, ref } from "vue";
import { useAuthStore } from "@/stores/auth";
import { useTableUiStore } from "@/aiTable/public/table";
import { useIsRuleEnabled } from "@/composables/rules/useOptionalRules";
import type { LootDropChoice } from "@/types/chat.types";


interface LootDropRequest {
  itemLabel: string;
  resolve: (choice: LootDropChoice | null) => void;
}

// Module-level singleton like useConfirm: one question at a time, answered by the
// dialog mounted once in App.vue.
const request = ref<LootDropRequest | null>(null);

export function useLootDropChoice() {
  /** Resolves null when the DM cancels. */
  function ask(itemLabel: string): Promise<LootDropChoice | null> {
    // A second ask while one is open would orphan the first promise forever; cancel it.
    request.value?.resolve(null);
    return new Promise((resolve) => {
      request.value = { itemLabel, resolve };
    });
  }

  function resolve(choice: LootDropChoice | null) {
    request.value?.resolve(choice);
    request.value = null;
  }

  return { ask, request, resolve };
}

/**
 * Whether a drop from this client must first ask the DM. A DM playing the player
 * view is playing a player: asking them would hand out loot they cannot hand out.
 */
export function useLootDropPolicy() {
  const auth = useAuthStore();
  const tableUi = useTableUiStore();
  const ruleOn = useIsRuleEnabled("need_or_greed");
  const asks = computed(() => auth.isDM && !tableUi.playingAs && ruleOn.value);
  return { asks };
}
