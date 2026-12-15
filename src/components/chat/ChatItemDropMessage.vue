<template>
  <div
    class="max-w-[90%] rounded-lg border overflow-hidden"
    :class="
      meta.claimed_by_user_id
        ? 'border-border bg-muted/40'
        : 'border-tone-caution/30 bg-tone-caution/5'
    "
  >
    <div class="px-3 py-2 border-b border-border/50 flex items-center gap-2">
      <IconLoot class="h-3.5 w-3.5 text-ink-caution shrink-0" />
      <span class="text-label text-muted-foreground">
        {{ senderName }} dropped loot
      </span>
    </div>
    <div class="px-3 py-2.5">
      <!-- Optional art object image -->
      <img
        v-if="shownArt(meta.image_url) && !lowArt"
        :src="shownArt(meta.image_url) ?? undefined"
        alt=""
        class="w-full rounded mb-2 object-cover max-h-40"
      />
      <div class="flex items-baseline gap-2 mb-1">
        <component
          :is="detailsRef ? 'button' : 'span'"
          :type="detailsRef ? 'button' : undefined"
          class="text-body font-semibold text-foreground text-left"
          :class="
            detailsRef
              ? 'hover:text-ink-caution transition-colors cursor-pointer'
              : ''
          "
          @click="detailsRef && emit('toggle-details', messageId)"
        >
          {{ meta.quantity > 1 ? `${meta.quantity}× ` : "" }}{{ meta.item_name }}
          <span
            v-if="
              meta.quantity_remaining !== undefined &&
              meta.quantity > 1 &&
              meta.quantity_remaining! < meta.quantity
            "
            class="text-label text-ink-caution/70 ml-1"
          >({{ meta.quantity_remaining }} left)</span>
        </component>
        <QualityBadge v-if="meta.quality" :quality="meta.quality" size="sm" />
        <span
          v-if="meta.item_rarity && !unidentified"
          class="text-caption-sm text-muted-foreground"
        >
          {{ itemRarityLabel(meta.item_rarity) }}
        </span>
      </div>
      <!-- Optional description -->
      <p
        v-if="meta.description"
        class="text-caption text-muted-foreground/80 italic mb-1.5 leading-snug"
      >{{ meta.description }}</p>
      <!-- Expand details toggle (vault items only) -->
      <AppButton
        v-if="detailsRef"
        variant="ghost"
        size="inline-xs"
        class="mb-1"
        :label="expanded ? 'Hide Details' : 'Show Details'"
        @click="emit('toggle-details', messageId)"
      >
        <template #icon>
          <IconChevronDown
            class="h-3 w-3 transition-transform"
            :class="expanded ? 'rotate-180' : ''"
          />
        </template>
      </AppButton>
      <ChatItemDropDetails v-if="expanded && detailsRef" :item-id="detailsRef" :unidentified="unidentified" />

      <ChatLootRollPanel
        v-if="meta.roll"
        :message-id="messageId"
        :roll="meta.roll"
        :claims="meta.claims"
        :is-d-m="isDM"
        :linked-party-member-id="linkedPartyMemberId"
        @choose="emit('loot-roll-choose', $event)"
        @end="emit('loot-roll-end', $event)"
      />

      <!-- ── Stacked drop: remaining count + grab buttons ───────── -->
      <template v-if="meta.claims !== undefined">
        <!-- All claimed -->
        <div
          v-if="meta.quantity_remaining === 0"
          class="text-caption text-muted-foreground italic mt-1"
        >
          All claimed
          <span v-if="meta.claims?.length">
           by {{ meta.claims!.map(c => c.name).join(', ') }}
          </span>
        </div>
        <!-- Still available -->
        <template v-else>
          <p class="text-caption-sm text-ink-caution/80 mt-1">
            {{ meta.quantity_remaining }} remaining
          </p>
          <div
            v-if="grabbedSummary"
            class="text-caption text-muted-foreground italic mt-1"
          >
            Grabbed by {{ grabbedSummary }}
          </div>
          <div v-if="!rollOpen" class="flex flex-wrap gap-1.5 mt-1.5">
            <template v-if="linkedPartyMemberId">
              <AppButton
                v-if="meta.quantity! > 1"
                variant="tinted"
                tone="caution"
                emphasis="soft"
                size="xs"
                label="Grab 1"
                @click="emit('grab', { messageId, qty: 1, intoStash: false })"
              />
              <AppButton
                variant="tinted"
                tone="caution"
                emphasis="soft"
                size="xs"
                :label="meta.quantity! > 1 ? 'Grab All' : 'Grab'"
                @click="emit('grab', { messageId, qty: -1, intoStash: false })"
              />
              <AppButton
                variant="subtle"
                size="xs"
                label="To Stash"
                @click="emit('grab', { messageId, qty: -1, intoStash: true })"
              />
            </template>
            <div v-if="isDM && npcs.length > 0" class="w-36">
              <EntityCombobox
                :model-value="npcSelectValue"
                :options="npcs"
                placeholder="To NPC…"
                @update:model-value="onClaimToNpc"
              />
            </div>
          </div>
        </template>
      </template>

      <!-- ── Legacy single-claim (messages without claims array) ─── -->
      <template v-else>
        <div
          v-if="meta.claimed_by_user_id"
          class="text-caption text-muted-foreground italic"
        >
          Claimed by {{ meta.claimed_by_name }}
          <span
            v-if="!meta.claimed_party_member_id && !meta.npc_id"
          >(party stash)</span>
        </div>
        <div v-else-if="!rollOpen" class="flex flex-wrap gap-1.5 mt-2">
          <template v-if="linkedPartyMemberId">
            <AppButton
              variant="tinted"
              tone="caution"
              emphasis="soft"
              size="xs"
              label="Claim"
              @click="emit('claim', { messageId, intoStash: false })"
            />
            <AppButton
              variant="subtle"
              size="xs"
              label="To Stash"
              @click="emit('claim', { messageId, intoStash: true })"
            />
          </template>
          <div v-if="isDM && npcs.length > 0" class="w-36">
            <EntityCombobox
              :model-value="npcSelectValue"
              :options="npcs"
              placeholder="To NPC…"
              @update:model-value="onClaimToNpc"
            />
          </div>
        </div>
      </template>
      <p class="text-caption-sm text-muted-foreground/50 mt-1.5">
        {{ timeLabel }}
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useLowArt } from '@/composables/useLowArt';
import { useHideAiArt } from '@/composables/ai/useHideAiArt';
import { IconChevronDown, IconLoot } from '@/lib/icons';
import ChatItemDropDetails from '@/components/chat/ChatItemDropDetails.vue';
import ChatLootRollPanel from '@/components/chat/ChatLootRollPanel.vue';
import QualityBadge from '@/components/inventory/QualityBadge.vue';
import AppButton from '@/components/common/controls/AppButton.vue';
import EntityCombobox from '@/components/common/controls/EntityCombobox.vue';
import { inventoryItemRef } from '@/lib/itemRef';
import { dropIsIdentified } from '@/lib/items/dropIdentified';
import { itemRarityLabel } from '@/types/item.types';
import type { ItemDropMetadata, LootRollChoice } from '@/types/chat.types';

const {
  messageId,
  meta,
  senderName,
  expanded = false,
  isDM = false,
  linkedPartyMemberId = null,
  npcs = [],
  npcSelectValue = '',
  timeLabel,
} = defineProps<{
  messageId: string;
  meta: ItemDropMetadata;
  senderName: string | null;
  expanded?: boolean;
  isDM?: boolean;
  linkedPartyMemberId?: string | null;
  npcs?: { id: string; name: string }[];
  npcSelectValue?: string;
  timeLabel: string;
}>();

const { lowArt } = useLowArt();
const { shownArt } = useHideAiArt();

/** The catalogue entry behind the drop, on its base when it has one: a vault uuid or a shared library id. */
const itemRef = computed(() => inventoryItemRef({ item_id: meta.item_id, library_item_id: meta.library_item_id ?? null, base_library_item_id: meta.base_library_item_id ?? null }));

/** The entry whose details the card opens: none for a player while the drop is unidentified, since the entry says what it is. */
const detailsRef = computed(() => (isDM || meta.is_identified !== false ? itemRef.value : null));

/** A player is not yet told what an unidentified item is; the DM, who handed it out, still reads it. */
const unidentified = computed(() => !isDM && !dropIsIdentified(meta));

/** A Need or Greed window is open: grabbing and claiming wait for it. */
const rollOpen = computed(() => meta.roll !== undefined && meta.roll.resolved_at === null);

/** Names of grabbers (with per-person totals) while a stack is partially claimed. */
const grabbedSummary = computed(() => {
  const claims = meta.claims;
  if (!claims?.length) return '';
  const totals = new Map<string, { name: string; qty: number }>();
  for (const c of claims) {
    const existing = totals.get(c.user_id);
    if (existing) existing.qty += c.qty;
    else totals.set(c.user_id, { name: c.name, qty: c.qty });
  }
  return Array.from(totals.values())
    .map(t => (t.qty > 1 ? `${t.name} ×${t.qty}` : t.name))
    .join(', ');
});

const emit = defineEmits<{
  'toggle-details': [messageId: string];
  claim: [payload: { messageId: string; intoStash: boolean }];
  grab: [payload: { messageId: string; qty: number; intoStash: boolean }];
  'claim-to-npc': [payload: { messageId: string; npcId: string; npcName: string }];
  'loot-roll-choose': [payload: { messageId: string; choice: LootRollChoice }];
  'loot-roll-end': [payload: { messageId: string }];
}>();

function onClaimToNpc(npcId: string) {
  if (!npcId) return;
  const npc = npcs.find(n => n.id === npcId);
  if (!npc) return;
  emit('claim-to-npc', { messageId, npcId, npcName: npc.name });
}
</script>
