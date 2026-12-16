<template>
  <div
    class="max-w-[90%] rounded-lg border overflow-hidden"
    :class="
      empty
        ? 'border-border bg-muted/40'
        : 'border-tone-caution/30 bg-tone-caution/5'
    "
  >
    <div class="px-3 py-2 border-b border-border/50 flex items-center gap-2">
      <IconPackageOpen class="h-3.5 w-3.5 text-ink-caution shrink-0" />
      <span class="text-label text-muted-foreground flex-1 truncate">
        {{ senderName }} dropped {{ meta.loot_table_name }}
      </span>
      <span class="text-label text-muted-foreground shrink-0">
        {{ meta.claims?.length ?? 0 }} / {{ meta.claims_total ?? 0 }}
      </span>
    </div>

    <div class="px-3 py-2.5 flex flex-col gap-2.5">
      <img
        v-if="shownArt(meta.chest_image_url) && !lowArt"
        :src="shownArt(meta.chest_image_url) ?? undefined"
        alt="Chest"
        class="w-full rounded object-cover max-h-40"
      />

      <ul class="flex flex-col gap-1.5">
        <li
          v-for="atom in meta.rolled_atoms ?? []"
          :key="atom.atom_id"
          class="flex items-center gap-2 rounded px-2 py-1.5 transition-colors"
          :class="
            atomClaim(atom.atom_id)
              ? 'bg-muted/40 opacity-70'
              : 'bg-muted/20 hover:bg-muted/40'
          "
        >
          <!-- Item atom -->
          <template v-if="(atom.type ?? 'item') === 'item'">
            <div v-if="atom.item_image_url && !lowArt" class="w-7 h-7 rounded overflow-hidden shrink-0">
              <FocalImage :src="atom.item_image_url" :alt="atom.item_name" format="square" class="w-full h-full" />
            </div>
            <IconPackage v-else class="w-5 h-5 text-muted-foreground shrink-0" />
            <div class="flex-1 min-w-0">
              <div class="flex items-baseline gap-2">
                <span class="text-body font-semibold text-foreground truncate">{{ atom.item_name }}</span>
                <span v-if="atom.item_rarity && (isDM || isKnown(atom))" class="text-eyebrow text-muted-foreground shrink-0">{{ itemRarityLabel(atom.item_rarity) }}</span>
              </div>
              <span v-if="atomClaim(atom.atom_id)" class="text-caption-sm text-muted-foreground italic">
                claimed by {{ atomClaim(atom.atom_id)!.claimed_by_name }}
              </span>
            </div>
          </template>

          <!-- Currency atom -->
          <template v-else-if="atom.type === 'currency'">
            <IconCoins class="w-5 h-5 text-ink-caution shrink-0" />
            <div class="flex-1 min-w-0">
              <div class="flex items-baseline gap-2">
                <span class="text-body font-semibold text-foreground truncate">
                  {{ atom.currency_label ? atom.currency_label + ': ' : '' }}<CoinAmount :coins="atom.coins ?? {}" />
                </span>
              </div>
              <span v-if="atomClaim(atom.atom_id)" class="text-caption-sm text-muted-foreground italic">
                claimed by {{ atomClaim(atom.atom_id)!.claimed_by_name }}
              </span>
            </div>
          </template>

          <!-- Fallback (unknown future atom types) -->
          <template v-else>
            <IconPackage class="w-5 h-5 text-muted-foreground shrink-0" />
            <div class="flex-1 min-w-0">
              <span class="text-body font-semibold text-foreground truncate">{{ atom.item_name }}</span>
              <span v-if="atomClaim(atom.atom_id)" class="text-caption-sm text-muted-foreground italic block">
                claimed by {{ atomClaim(atom.atom_id)!.claimed_by_name }}
              </span>
            </div>
          </template>

          <button
            v-if="!atomClaim(atom.atom_id) && !empty && linkedPartyMemberId"
            type="button"
            class="text-label-lg font-semibold px-2.5 py-1 rounded bg-primary text-primary-foreground hover:opacity-90 transition-opacity shrink-0"
            @click="emit('claim-loot-chest', { messageId, atomId: atom.atom_id })"
          >
            Claim
          </button>
        </li>
      </ul>

      <p
        v-if="empty"
        class="text-caption text-muted-foreground italic text-center"
      >
        Chest is empty.
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useLowArt } from '@/composables/useLowArt';
import { useHideAiArt } from '@/composables/ai/useHideAiArt';
import { IconCoins, IconPackage, IconPackageOpen } from '@/lib/icons';
import CoinAmount from '@/components/currency/CoinAmount.vue';
import FocalImage from '@/components/common/media/FocalImage.vue';
import type { LootChestAtom, LootChestMetadata, LootChestClaim } from '@/types/chat.types';
import { dropIsIdentified } from '@/lib/items/dropIdentified';
import { itemRarityLabel } from '@/types/item.types';

const {
  messageId,
  meta,
  senderName,
  linkedPartyMemberId = null,
  isDM = false,
} = defineProps<{
  messageId: string;
  meta: LootChestMetadata;
  senderName: string | null;
  /** The viewer's linked character. Claiming needs one — the item/coins have
   *  nowhere to go without it, and claiming anyway destroys the reward. */
  linkedPartyMemberId?: string | null;
  /** The DM rolled the chest and reads every rarity. */
  isDM?: boolean;
}>();

/** A claimed chest item is identified only when it is mundane, so only that one's rarity is said. */
const isKnown = (atom: LootChestAtom) => dropIsIdentified({ item_rarity: atom.item_rarity ?? null });

const { lowArt } = useLowArt();
const { shownArt } = useHideAiArt();
const emit = defineEmits<{
  'claim-loot-chest': [payload: { messageId: string; atomId: string }];
}>();

const empty = computed(
  () => (meta.claims?.length ?? 0) >= (meta.claims_total ?? 0),
);

function atomClaim(atomId: string): LootChestClaim | null {
  return meta.claims?.find(c => c.atom_id === atomId) ?? null;
}
</script>
