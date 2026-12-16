<template>
  <!-- A phone has no room for an empty notice: Attacks belong on its first screen. Hidden, not removed, so the rest
       card in the slot keeps its follow-up dialogs. -->
  <HearthSection title="Waiting for you" :class="rows.length || rest || lootFailed ? undefined : 'max-md:hidden'">
    <template v-if="count" #end>
      <span class="flex items-center gap-1.5 text-label text-muted-foreground">
        <EntityNewDot :is-new="true" size="sm" :title="`${count} waiting`" />
        {{ count }}
      </span>
    </template>

    <!-- What needs more than a card of this list, such as a called rest; it is in the count but not in the list. -->
    <slot name="cards" />

    <div v-if="lootFailed" role="alert" class="flex flex-wrap items-center gap-2 text-body text-ink-caution">
      <span>Couldn't read the loot on the table.</span>
      <AppButton variant="subtle" size="md" class="pointer-coarse:min-h-11" label="Try again" @click="retryLoot" />
    </div>

    <ul v-if="rows.length" class="flex flex-col gap-1.5">
      <HearthWaitingCard
        v-for="w in rows"
        :key="w.key"
        :row="w"
        :member-id="memberId"
        :busy="pending.has(w.key)"
        @take="take(w)"
        @claim-coins="claimCoins(w)"
        @ack="acknowledge(w)"
        @choose="choose(w, $event)"
        @open-chat="appUi.openChatAt(w.messageId)"
      />
    </ul>
    <p v-else-if="!rest && !lootFailed" class="text-body text-muted-foreground">Nothing waiting for you.</p>
  </HearthSection>
</template>

<script setup lang="ts">
import { reactive } from "vue";
import HearthSection from "./HearthSection.vue";
import HearthWaitingCard from "./HearthWaitingCard.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import EntityNewDot from "@/components/common/entity/EntityNewDot.vue";
import { useChatSendFailure } from "@/composables/campaign/chatSendErrors";
import { useLootClaims } from "@/composables/campaign/useLootClaims";
import { useHearthWaiting, type WaitingRow } from "@/composables/player/useHearthWaiting";
import { useSeatMember } from "@/composables/player/usePlayerNavPrefs";
import { useAppUiStore } from "@/stores/ui/app";
import type { ItemDropMetadata, LootRollChoice } from "@/types/chat.types";

/**
 * What the table has put in front of this player. A drop, coins and a coin split
 * are settled here, by the same claims the chat cards make, so whichever is
 * tapped first wins. A chest and an offer open in the chat; a handout opens its page.
 */
const appUi = useAppUiStore();
const { rows, rest, count, messages, lootFailed, retryLoot } = useHearthWaiting();
const { memberId } = useSeatMember();
const loot = useLootClaims({ memberId: () => memberId.value });
loot.watchRollClock(messages);
const { reportChatFailure } = useChatSendFailure();

/** Cards with a claim in flight: a second tap on a stack would take a second one. */
const pending = reactive(new Set<string>());

async function once(row: WaitingRow, work: () => Promise<void>) {
  if (pending.has(row.key)) return;
  pending.add(row.key);
  try {
    await work();
  } finally {
    pending.delete(row.key);
  }
}

function take(row: WaitingRow) {
  const message = row.drop?.message;
  if (!message) return;
  const meta = message.metadata as ItemDropMetadata;
  // The chat card's two claims: a drop that lists its takers is grabbed from, one or all there is of a single item.
  void once(row, () => (meta.claims === undefined ? loot.claimItem(message, false) : loot.grabItem(message, meta.quantity > 1 ? 1 : -1, false)));
}

function claimCoins(row: WaitingRow) {
  const message = row.drop?.message;
  if (message) void once(row, () => loot.claimCurrency(message));
}

function choose(row: WaitingRow, choice: LootRollChoice) {
  void once(row, () => loot.chooseRoll(row.messageId, choice));
}

function acknowledge(row: WaitingRow) {
  void once(row, async () => {
    try {
      await loot.ackSplit(row.messageId);
    } catch (e) {
      reportChatFailure(e, "mark those coins as seen");
    }
  });
}
</script>
