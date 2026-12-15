<template>
  <AppModal :open="!!inv" size="md" :dismissable="!catalogueBusy" @close="emit('close')">
    <template v-if="inv">
      <ModalHeader :title="inv.name" :closeable="!catalogueBusy" @close="emit('close')" />

      <!-- Body: use first (what it is, what you can do with it), then the rules text,
           then the bookkeeping (stack, notes, selling). The picture is a thumbnail that
           opens the lightbox; on md+ it is a larger column beside everything else. -->
      <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 md:p-5">
        <div
          class="grid gap-x-3 gap-y-4 md:gap-x-5"
          :class="showPicture ? 'grid-cols-[5rem_1fr] md:grid-cols-[11rem_1fr]' : 'grid-cols-1'"
        >
          <!-- Art: mundane art when unidentified (if present), else identified art -->
          <div
            v-if="showPicture"
            class="self-start overflow-hidden rounded-lg border border-border md:row-span-2"
            style="aspect-ratio: 2/3"
          >
            <FocalImage
              :src="displayImageUrl"
              :focal-point="displayImageFocalPoint"
              :alt="`${inv.name}, full size`"
              record
              format="portrait"
              lightbox
              class="h-full"
              ai-badge="right"
            />
          </div>

          <!-- What it is, in one line -->
          <div class="min-w-0 self-center space-y-1">
            <QualityBadge :quality="inv.quality" />
            <p v-if="summaryLine" class="text-body font-semibold text-foreground">{{ summaryLine }}</p>
            <p v-if="vaultItem?.requires_attunement && localIdentified" class="text-caption text-muted-foreground">
              {{ attunementText(vaultItem.attunement_requirements) }}
            </p>
            <p v-if="inv.location === 'equipped'" class="text-caption text-muted-foreground">
              Equipped<span v-if="inv.is_attuned">, attuned</span>
            </p>
            <p v-else-if="inv.is_attuned" class="text-caption text-muted-foreground">Attuned</p>
            <!-- Low art: the picture column is gone, so its picture waits behind a button. -->
            <PortraitOnRequest v-if="lowArt" :src="displayImageUrl" :alt="inv.name" />
          </div>

          <div
            class="min-w-0 space-y-4"
            :class="showPicture ? 'col-span-2 md:col-span-1' : ''"
          >
            <!-- Actions: only what applies to this item right now -->
            <div v-if="hasActions" class="space-y-2" aria-label="Item actions" role="group">
              <div class="grid grid-cols-2 gap-2">
                <AppButton
                  v-if="inv.location === 'equipped'"
                  variant="subtle"
                  size="md"
                  label="Unequip"
                  @click="emit('unequip')"
                />
                <AppButton
                  v-else-if="equipOptions.length"
                  variant="primary"
                  size="md"
                  label="Equip"
                  :disabled="catalogueBusy || freeEquipOptions.length === 0"
                  @click="startEquip"
                />
                <AppButton
                  v-if="canAttune"
                  :variant="localAttuned ? 'subtle' : 'tinted'"
                  :tone="localAttuned ? 'neutral' : 'primary'"
                  emphasis="soft"
                  size="md"
                  :disabled="!localAttuned && attuneFull"
                  :label="localAttuned ? 'End attunement' : 'Attune'"
                  @click="toggleAttunement"
                />
                <AppButton
                  v-if="hasCharges"
                  variant="subtle"
                  size="md"
                  :disabled="currentCharges <= 0 || isUpdating || isCasting"
                  :label="`Spend a charge (${currentCharges} left)`"
                  @click="spendOne"
                />
                <AppButton
                  v-if="isConsumable"
                  variant="subtle"
                  size="md"
                  :disabled="isUpdating"
                  label="Consume"
                  @click="consume"
                />
                <!-- The DM gives (#1437 t7); a player drops. -->
                <div v-if="loot" class="[&>div]:w-full [&_button]:w-full">
                  <GiveToMenu :item="loot" :disabled="catalogueBusy" @given="emit('given')" />
                </div>
                <AppButton
                  v-else
                  variant="subtle"
                  size="md"
                  label="Drop to chat"
                  :disabled="catalogueBusy"
                  @click="emit('dropToChat')"
                />
              </div>

              <!-- A real choice of slot (main or off hand): ask, do not guess -->
              <div v-if="choosingSlot" class="rounded-lg border border-border bg-card/50 p-3 space-y-2">
                <p class="text-caption text-muted-foreground">Equip in which slot?</p>
                <div class="grid grid-cols-2 gap-2">
                  <AppButton
                    v-for="opt in freeEquipOptions"
                    :key="opt.slot"
                    variant="tinted"
                    tone="primary"
                    emphasis="soft"
                    size="md"
                    :label="opt.label"
                    @click="emit('equip', opt.slot)"
                  />
                </div>
              </div>

              <p v-if="equipBlockedHint" class="text-caption text-muted-foreground">{{ equipBlockedHint }}</p>
              <p v-if="attuneBlockedHint" class="text-caption text-muted-foreground">{{ attuneBlockedHint }}</p>
            </div>

            <!-- Spells (shown when item has associated spells and is identified) -->
            <div v-if="itemSpells?.length && localIdentified" class="rounded-lg border border-border bg-card/50 p-3 flex flex-col gap-2">
              <p class="text-eyebrow font-semibold text-muted-foreground">Spells</p>
              <div class="divide-y divide-border">
                <div
                  v-for="{ spell, entry } in itemSpells"
                  :key="spell.id"
                  class="flex items-center gap-2 py-2 first:pt-0 last:pb-0"
                >
                  <!-- School colour dot -->
                  <div class="h-2 w-2 shrink-0 rounded-full" :class="SCHOOL_BG[spell.school]" />
                  <!-- Name + level -->
                  <div class="flex-1 min-w-0">
                    <span class="text-body text-foreground">{{ spell.name }}</span>
                    <span class="text-label text-muted-foreground ml-1.5">{{ spellLevelText(spell, entry) }}</span>
                  </div>
                  <!-- An entry whose extra charges raise the level: the level is picked before the cast, and costs what it costs. -->
                  <AppSelect
                    v-if="extraMax(spell, entry) > 0"
                    :model-value="extraFor(spell, entry)"
                    tone="default"
                    size="caption"
                    weight="normal"
                    class="shrink-0"
                    :aria-label="`Level to cast ${spell.name} at`"
                    @update:model-value="setExtra(spell, $event)"
                  >
                    <option v-for="n in extraMax(spell, entry) + 1" :key="n" :value="n - 1">
                      {{ ordinal(castLevelFor(spell, entry, n - 1)) }} · {{ chargesText(entry.cost + n - 1) }}
                    </option>
                  </AppSelect>
                  <!-- Cast button -->
                  <AppButton
                    variant="tinted"
                    tone="primary"
                    emphasis="soft"
                    size="md"
                    class="shrink-0"
                    :disabled="castBlock(spell, entry) !== null || isCasting || isUpdating"
                    :tooltip="castBlock(spell, entry) ?? castButtonTitle(spell, entry)"
                    :label="castLabel(spell, entry)"
                    :icon="IconWand"
                    icon-size="xs"
                    @click="castSpell(spell, entry)"
                  />
                </div>
              </div>
              <!-- A feature rider for the cast spell (Potent Spellcasting): the carrier ticks it before the dice are thrown (#1409) -->
              <SpellDamagePicker
                v-if="pendingDamage"
                :member="pendingDamage.member"
                :features="carrierFeatures"
                :spell-level="pendingDamage.spellLevel"
                :lines="pendingDamage.lines"
                :label="pendingDamage.label"
                :can-crit="pendingDamage.canCrit"
                @rolled="settleDamage"
                @cancel="settleDamage"
              />
            </div>

            <!-- Charges (only shown when vault item has charges AND item is identified).
                 Spending is in the actions row; this is the count and the recharge. -->
            <div v-if="hasCharges" class="rounded-lg border border-border bg-card/50 p-3 flex flex-col gap-3">
              <div class="flex items-center justify-between">
                <span class="text-label-lg font-semibold text-muted-foreground uppercase">Charges</span>
                <span class="text-heading-sm font-bold text-foreground">
                  {{ currentCharges }} / {{ vaultItem?.charges }}
                </span>
              </div>

              <!-- Charge pips -->
              <div class="flex flex-wrap gap-1.5">
                <div
                  v-for="n in vaultItem?.charges"
                  :key="n"
                  class="h-3 w-3 rounded-full border transition-colors"
                  :class="n <= currentCharges ? 'bg-primary border-primary' : 'bg-muted border-border'"
                />
              </div>

              <AppButton
                v-if="vaultItem?.recharge"
                variant="subtle"
                size="md"
                :disabled="currentCharges >= (vaultItem?.charges ?? 0) || isUpdating"
                label="Recharge"
                @click="recharge"
              />

              <p v-if="vaultItem?.recharge" class="text-caption text-muted-foreground italic">
                {{ formatItemRecharge(vaultItem.recharge) }}
              </p>
            </div>

            <!-- Stat block: type / rarity / cost / weight -->
            <ItemStatBlock v-if="vaultItem" :item="vaultItem" :is-identified="localIdentified" omit-summary-rows />
            <slot name="catalogue-actions" />

            <!-- Description: mundane when unidentified, full when identified -->
            <div v-if="displayDescription" class="flex flex-col gap-1">
              <p class="text-label-lg font-semibold text-primary uppercase">Description</p>
              <RichTextViewer :content="displayDescription" />
            </div>

            <!-- Bundle contents (packs only) -->
            <div
              v-if="vaultItem?.bundle_items?.length"
              class="rounded-lg border border-border bg-card/50 p-3 flex flex-col gap-2"
            >
              <p class="text-eyebrow font-semibold text-muted-foreground">Contents</p>
              <LibraryGearList :items="vaultItem.bundle_items" />
            </div>

            <!-- Written contents + player entries. `vaultItem.content` is already
                 nulled by the get_player_visible_items projection while
                 unidentified, so ItemDocumentSection naturally renders nothing
                 extra — no separate identified gate needed here. -->
            <ItemDocumentSection
              v-if="documentItem"
              :item="documentItem"
              :campaign-id="activeCampaignId"
              :can-write-entries="canWriteEntries"
              :author-party-member-id="authorPartyMemberId"
              :can-moderate="canModerate"
            />

            <!-- Curse (DM sees it always with reveal toggle; players only see it when revealed) -->
            <div
              v-if="vaultItem?.curse_description && (canIdentify || inv?.curse_revealed)"
              class="rounded-lg border border-destructive/30 bg-destructive/5 p-3 flex flex-col gap-2"
            >
              <div class="flex items-center justify-between gap-2">
                <p class="text-label-lg font-semibold text-destructive uppercase">Curse</p>
                <AppButton
                  v-if="canIdentify && inv"
                  :variant="inv.curse_revealed ? 'tinted' : 'subtle'"
                  tone="caution"
                  emphasis="outline"
                  size="xs"
                  :disabled="isTogglingCurse"
                  @click="toggleCurseReveal"
                >
                  <template #icon>
                    <IconReveal v-if="inv.curse_revealed" class="h-3 w-3" />
                    <IconHide v-else class="h-3 w-3" />
                  </template>
                  {{ inv.curse_revealed ? 'Revealed to players' : 'Hidden from players' }}
                </AppButton>
              </div>
              <RichTextViewer :content="vaultItem.curse_description" />
            </div>

            <!-- Quality (DM only, any row) -->
            <div
              v-if="isRealDm"
              class="rounded-lg border border-border bg-card/50 p-3 flex items-center justify-between gap-3"
            >
              <div class="flex min-w-0 flex-col gap-0.5">
                <span class="text-label-lg font-semibold text-muted-foreground uppercase">Quality</span>
                <span class="text-caption text-muted-foreground italic">
                  {{ qualityHint }}
                </span>
              </div>
              <AppSelect
                :model-value="inv.quality"
                tone="default"
                size="caption"
                weight="normal"
                aria-label="Item quality"
                @update:model-value="setQuality"
              >
                <option v-for="q in ITEM_QUALITIES" :key="q" :value="q">{{ QUALITY_LABELS[q] }}</option>
              </AppSelect>
            </div>

            <!-- Identification status (DM only, magic items) -->
            <div
              v-if="canIdentify && inv && vaultItem && vaultItem.rarity !== 'mundane'"
              class="rounded-lg border p-3 flex items-center justify-between gap-3 transition-colors"
              :class="localIdentified
                ? 'border-border bg-card/50'
                : 'border-tone-caution/30 bg-tone-caution/5'"
            >
              <div class="flex flex-col gap-0.5">
                <span
                  class="text-label-lg font-semibold uppercase"
                  :class="localIdentified ? 'text-muted-foreground' : 'text-ink-caution/80'"
                >{{ localIdentified ? 'Identified' : 'Unidentified' }}</span>
                <span class="text-caption text-muted-foreground italic">
                  {{ localIdentified ? 'Players see the full description' : 'Players see only the mundane description' }}
                </span>
              </div>
              <AppButton
                :variant="localIdentified ? 'subtle' : 'tinted'"
                tone="caution"
                emphasis="outline"
                fill="tone"
                size="xs"
                class="shrink-0"
                :label="localIdentified ? 'Unidentify' : 'Identify'"
                @click="toggleIdentified"
              />
            </div>

            <!-- Quantity (always shown) -->
            <div class="rounded-lg border border-border bg-card/50 p-3 flex items-center justify-between gap-3">
              <span class="text-label-lg font-semibold text-muted-foreground uppercase">Quantity</span>
              <div class="flex items-center gap-2">
                <AppButton
                  variant="subtle"
                  fill="muted"
                  size="icon-sm"
                  :icon="IconMinus"
                  aria-label="One fewer"
                  :disabled="inv.quantity <= 1"
                  @click="adjustQty(-1)"
                />
                <span class="text-heading-sm font-bold text-foreground min-w-8 text-center">{{ inv.quantity }}</span>
                <AppButton
                  variant="subtle"
                  fill="muted"
                  size="icon-sm"
                  :icon="IconAdd"
                  aria-label="One more"
                  @click="adjustQty(1)"
                />
              </div>
            </div>

            <!-- Notes: shared per-instance text — the player's own reminder
                 ("special qualities"), visible to whoever holds the item — #809 -->
            <div class="rounded-lg border border-border bg-card/50 p-3">
              <p class="text-eyebrow font-semibold text-muted-foreground mb-1">Notes</p>
              <AppButton
                v-if="!editingNotes && !localNotes"
                variant="subtle"
                size="sm"
                label="Add a note"
                @click="startEditingNotes"
              />
              <div v-else-if="editingNotes" class="flex flex-col gap-2">
                <RichTextEditor v-model="draftNotes" size="sm" placeholder="Special qualities, reminders…" />
                <div class="flex gap-2">
                  <AppButton variant="primary" size="xs" label="Save" @click="saveNotes" />
                  <AppButton variant="subtle" size="xs" label="Cancel" @click="cancelEditingNotes" />
                </div>
              </div>
              <div v-else class="flex flex-col gap-2">
                <RichTextViewer :content="localNotes" />
                <AppButton variant="subtle" size="sm" label="Edit" class="self-start" @click="startEditingNotes" />
              </div>
            </div>

            <!-- Sell form -->
            <div class="border-t border-border pt-4">
              <AppButton
                v-if="!sellOpen"
                variant="ghost"
                size="inline-xs"
                :icon="IconShop"
                label="List for Sale"
                :disabled="catalogueBusy"
                @click="openSell"
              />
              <div v-else class="space-y-2">
                <p class="text-eyebrow text-ink-caution/80 ">List for Sale</p>
                <CoinInput v-model="sellPrice" size="xs" />
                <div class="flex gap-2">
                  <AppButton
                    variant="primary"
                    size="xs"
                    class="flex-1"
                    :disabled="!sellHasPrice"
                    label="Post to Chat"
                    @click="confirmSell"
                  />
                  <AppButton variant="subtle" size="xs" label="Cancel" @click="sellOpen = false" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </template>
    <PutItOnDialog v-bind="putOnDialog" @confirm="confirmPutOn" @close="dismissPutOn" />
  </AppModal>
</template>

<script setup lang="ts">
import { attunementText } from "@/lib/items/attunementText";
import { computed, ref, watch } from "vue";
import { storeToRefs } from "pinia";
import { IconAdd, IconHide, IconMinus, IconReveal, IconShop, IconWand } from '@/lib/icons';
import CoinInput from "@/components/currency/CoinInput.vue";
import { useCurrency } from "@/composables/currency/useCurrency";
import { hasCoins, type Coins } from "@/lib/currency/currency";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import QualityBadge from "@/components/inventory/QualityBadge.vue";
import { ITEM_QUALITIES, QUALITY_LABELS, QUALITY_MODIFIER } from "@/lib/items/quality";
import AppModal from "@/components/common/overlays/AppModal.vue";
import ModalHeader from "@/components/common/overlays/ModalHeader.vue";
import FocalImage from "@/components/common/media/FocalImage.vue";
import PortraitOnRequest from "@/components/common/media/PortraitOnRequest.vue";
import { useLowArt } from "@/composables/useLowArt";
import RichTextViewer from "@/components/common/richtext/RichTextViewer.vue";
import RichTextEditor from "@/components/common/richtext/RichTextEditor.vue";
import ItemStatBlock from "@/components/inventory/ItemStatBlock.vue";
import GiveToMenu from "@/components/items/GiveToMenu.vue";
import { rowGiveDescriptor } from "@/components/inventory/rowLoot";
import { itemSummaryLine, type EquipOption, visibleCost } from "@/components/inventory/itemDetailSummary";
import LibraryGearList from "@/components/items/LibraryGearList.vue";
import ItemDocumentSection from "@/components/items/ItemDocumentSection.vue";
import { tiptapToPlainText } from "@/lib/tiptap/tiptapText";
import { useUpdateInventoryItem } from "@/composables/items/usePartyInventory";
import { useSpendInventoryCharges } from "@/composables/items/useSpendInventoryCharges";
import PutItOnDialog from "@/components/spells/PutItOnDialog.vue";
import SpellDamagePicker from "@/components/features/SpellDamagePicker.vue";
import { useCharacterFeatures } from "@/composables/features/useCharacterFeatures";
import { useParty } from "@/composables/party/useParty";
import { castBlockedReason, castCost, castLevelFor, chargesText, maxExtraCharges, useCastFromItem } from "@/composables/inventory/useCastFromItem";
import { ordinal } from "@/lib/ordinal";
import { useToast } from "@/composables/useToast";
import { useMarkRead } from "@/composables/player/useReadItems";
import { useAuthStore } from "@/stores/auth";
import { useTableUiStore } from "@/aiTable/public/table";
import { useCampaignStore } from "@/stores/campaign";
import { useSpellsByIds } from "@/composables/spells/useSpellsByIds";
import { formatItemRecharge, parseItemMechanics } from "@/rules/items/itemRules";
import { SCHOOL_BG } from "@/types/spell.types";
import type { Spell } from "@/types/spell.types";
import type { InventorySlot, ItemQuality, PartyInventoryItem } from "@/types/inventory.types";
import type { Item } from "@/types/item.types";
import type { ItemSpell } from "@/types/itemRules.types";
import { entryIdOf } from "@/lib/itemRef";

const props = defineProps<{
  inv: PartyInventoryItem | null;
  vaultItem: Item | null;
  attunedCount: number;
  canIdentify?: boolean;
  catalogueBusy?: boolean;
  /** Slots this item can go in, from the parent that knows what is worn. Empty = it cannot be equipped. */
  equipOptions: EquipOption[];
}>();

const emit = defineEmits<{
  close: [];
  unequip: [];
  equip: [slot: InventorySlot];
  dropToChat: [];
  /** The DM's "Give to…" handed the row out: it has left this pack. */
  given: [];
  sell: [price: Coins];
  consume: [id: string]; // scroll fully used up — parent should remove the inventory row
}>();

// ── Written contents + entries ───────────────────────────────────────────────
// This panel is the player surface (mounted only from PlayerInventoryView),
// but the same view also renders for the DM's own real access (canIdentify
// follows the identical `isDM && !playingAs` gate) and for playing a character —
// mirror ItemSheet.vue's split rather than assuming a single audience.
const auth = useAuthStore();
const tableUi = useTableUiStore();
const { activeCampaignId } = storeToRefs(useCampaignStore());

const isRealDm = computed(() => auth.isDM && !tableUi.playingAs);
// `localIdentified`, not the row's own flag: the panel holds the row as it was opened, and an item just
// hidden here must not reach the chat with its true art and text.
const loot = computed(() =>
  isRealDm.value && props.inv ? rowGiveDescriptor({ ...props.inv, is_identified: localIdentified.value }, props.vaultItem) : null,
);
const authorPartyMemberId = computed(() =>
  isRealDm.value ? null : (tableUi.playingAsMemberId ?? auth.linkedPartyMemberId),
);
const canWriteEntries = computed(() => isRealDm.value || (props.vaultItem?.content_player_writable ?? false));
const canModerate = computed(() => isRealDm.value);
// The written contents and the entries players add belong to the item's entry, whichever base it is held on (#1359): a held item's id is `entry@base`.
const documentItem = computed(() =>
  props.vaultItem !== null && props.vaultItem.id !== entryIdOf(props.vaultItem.id) ? { ...props.vaultItem, id: entryIdOf(props.vaultItem.id) } : props.vaultItem,
);

const { mutate: markRead } = useMarkRead();
// Mark the tome read whenever the panel opens on an item that has content —
// mirrors PlayerLocationDialog.vue's open-marks-read idiom.
watch(
  () => props.inv?.id,
  (id) => {
    if (id && props.vaultItem && props.vaultItem.content !== null) {
      markRead({ entityType: "item_document", entityId: entryIdOf(props.vaultItem.id) });
    }
  },
);

const MAX_ATTUNED = 3;

const sellOpen  = ref(false);
const { parsePrice } = useCurrency();
const sellPrice = ref<Coins>({});
const sellHasPrice = computed(() => hasCoins(sellPrice.value));

function openSell() {
  const cost = visibleCost(props.vaultItem, localIdentified.value);
  sellPrice.value = (cost ? parsePrice(cost) : null) ?? {};
  sellOpen.value = true;
}

function confirmSell() {
  if (!sellHasPrice.value) return;
  emit('sell', sellPrice.value);
  sellOpen.value = false;
}

// Reset sell form when panel closes
watch(() => props.inv, () => { sellOpen.value = false; });

const { mutateAsync: updateInventoryItemRaw } = useUpdateInventoryItem();
const toast = useToast();

/** Save an inventory edit; a rejected write becomes a toast instead of an unhandled rejection. */
async function updateInventoryItem(args: Parameters<typeof updateInventoryItemRaw>[0]) {
  try {
    await updateInventoryItemRaw(args);
  } catch (error) {
    toast.error(toast.fromError(error, "Couldn't save that change."));
  }
}
const { mutateAsync: spendInventoryCharges } = useSpendInventoryCharges();
const isUpdating = ref(false);

/** Spend charges only while the row still holds what this screen shows. False (with the user told, the count back from the server) when it does not or the write failed. */
async function spendInventoryChargesOrTell(args: { id: string; from: number | null; to: number }): Promise<boolean> {
  try {
    if (await spendInventoryCharges(args)) return true;
    toast.error("The charges changed on another screen; check and try again.");
  } catch (error) {
    toast.error(toast.fromError(error, "Couldn't spend the charges."));
  }
  syncCharges(); // the spend may have changed the cache; the refetch that follows re-syncs again
  return false;
}

/** The roll modifiers come from the same table the craft uses, so the hint cannot drift from it. */
const qualityHint = `${ITEM_QUALITIES.flatMap((q) => {
  const mod = QUALITY_MODIFIER[q];
  if (mod === null || mod === 0) return [];
  return [`${QUALITY_LABELS[q]} ${mod < 0 ? "−" : "+"}${Math.abs(mod)}`];
}).join(", ")} to crafting rolls; ruined stock can't be used.`;

async function setQuality(value: ItemQuality | null | undefined) {
  if (!props.inv || !value || value === props.inv.quality) return;
  await updateInventoryItem({ id: props.inv.id, update: { quality: value } });
}

const isTogglingCurse = ref(false);
async function toggleCurseReveal() {
  if (!props.inv) return;
  isTogglingCurse.value = true;
  try {
    await updateInventoryItem({ id: props.inv.id, update: { curse_revealed: !props.inv.curse_revealed } });
  } finally {
    isTogglingCurse.value = false;
  }
}

const displayImageUrl = computed(() =>
  localIdentified.value
    ? props.vaultItem?.image_url
    : (props.vaultItem?.mundane_image_url || props.vaultItem?.image_url)
);

const { lowArt } = useLowArt();
/** The picture column: gone in low art, where the picture waits behind a Portrait button. */
const showPicture = computed(() => !!displayImageUrl.value && !lowArt.value);

const displayImageFocalPoint = computed(() =>
  localIdentified.value
    ? props.vaultItem?.image_focal_point
    : (props.vaultItem?.mundane_image_focal_point || props.vaultItem?.image_focal_point)
);

const displayDescription = computed(() =>
  localIdentified.value
    ? (props.vaultItem?.description ?? null)
    : (props.vaultItem?.mundane_description ?? null)
);

// Local optimistic charge count — avoids stale reads on rapid clicks before refetch
const localCharges = ref(0);
const localAttuned = ref(false);
const localIdentified = ref(true);

function syncCharges() {
  if (!props.vaultItem?.charges) { localCharges.value = 0; return; }
  localCharges.value = props.inv?.current_charges ?? props.vaultItem.charges;
}

// Sync when panel opens on a new item, or when the server value arrives after refetch
watch(() => [props.inv?.id, props.inv?.current_charges] as const, syncCharges, { immediate: true });
watch(() => [props.inv?.id, props.inv?.is_attuned] as const, () => {
  localAttuned.value = props.inv?.is_attuned ?? false;
}, { immediate: true });
watch(() => [props.inv?.id, props.inv?.is_identified] as const, () => {
  localIdentified.value = props.inv?.is_identified ?? true;
}, { immediate: true });

// Notes: local optimistic ref synced from props via watch — same idiom as
// localCharges/localAttuned/localIdentified above (#809).
const localNotes = ref<string | null>(null);
const editingNotes = ref(false);
const draftNotes = ref<string | null>(null);

watch(() => [props.inv?.id, props.inv?.notes] as const, () => {
  localNotes.value = props.inv?.notes ?? null;
  editingNotes.value = false;
}, { immediate: true });

function startEditingNotes() {
  draftNotes.value = localNotes.value;
  editingNotes.value = true;
}

function cancelEditingNotes() {
  editingNotes.value = false;
}

async function saveNotes() {
  if (!props.inv) return;
  const next = tiptapToPlainText(draftNotes.value).trim() ? draftNotes.value : null;
  localNotes.value = next;
  editingNotes.value = false;
  await updateInventoryItem({ id: props.inv.id, update: { notes: next } });
}

async function toggleIdentified() {
  if (!props.inv) return;
  localIdentified.value = !localIdentified.value;
  await updateInventoryItem({ id: props.inv.id, update: { is_identified: localIdentified.value } });
}

const currentCharges = computed(() => localCharges.value);

async function toggleAttunement() {
  if (!props.inv) return;
  localAttuned.value = !localAttuned.value;
  await updateInventoryItem({ id: props.inv.id, update: { is_attuned: localAttuned.value } });
}

// ── Actions row ───────────────────────────────────────────────────────────────
// What the player can do with this item right now. Each flag mirrors the gate the
// old card carried (attune and charges stay hidden until identified), so the
// unidentified masking is unchanged: no true type, rarity, text or attune.
const summaryLine = computed(() => itemSummaryLine(props.vaultItem, localIdentified.value));
const hasActions = computed(() => !!props.inv);
const hasCharges = computed(() => !!props.vaultItem?.charges && localIdentified.value);
const canAttune = computed(() => !!props.vaultItem?.requires_attunement && localIdentified.value);
const attuneFull = computed(() => props.attunedCount >= MAX_ATTUNED);
const attuneBlockedHint = computed(() =>
  canAttune.value && !localAttuned.value && attuneFull.value
    ? `You're attuned to ${MAX_ATTUNED} items, the most you can have. End one attunement to attune to this.`
    : null,
);
const isConsumable = computed(() => {
  const type = props.vaultItem?.item_type;
  return type === "potion" || type === "provision";
});

const freeEquipOptions = computed(() => props.equipOptions.filter((o) => o.free));
const choosingSlot = ref(false);
watch(() => props.inv?.id, () => { choosingSlot.value = false; });
const equipBlockedHint = computed(() => {
  if (props.inv?.location === "equipped" || !props.equipOptions.length || freeEquipOptions.value.length) return null;
  // An unidentified item must not name the slot it belongs in: that gives its type away.
  if (!localIdentified.value) return "The slot for this is taken. Unequip what's there first.";
  const names = props.equipOptions.map((o) => o.label.toLowerCase());
  return `Your ${names.join(" and ")} ${names.length > 1 ? "are" : "is"} taken. Unequip what's there first.`;
});

function startEquip() {
  const free = freeEquipOptions.value;
  if (free.length === 1) emit("equip", free[0]!.slot);
  else if (free.length > 1) choosingSlot.value = true;
}

/** Use up one of a stack (a potion, a ration); the last one removes the row. */
async function consume() {
  if (!props.inv) return;
  if (props.inv.quantity <= 1) {
    emit("consume", props.inv.id);
    return;
  }
  isUpdating.value = true;
  try {
    await updateInventoryItem({ id: props.inv.id, update: { quantity: props.inv.quantity - 1 } });
  } finally {
    isUpdating.value = false;
  }
}

async function adjustQty(delta: number) {
  if (!props.inv) return;
  const next = Math.max(1, props.inv.quantity + delta);
  await updateInventoryItem({ id: props.inv.id, update: { quantity: next } });
}

/** Spend one charge; the last of an item that may crumble on it asks the dice. */
async function spendOne() {
  if (!props.inv || !props.vaultItem?.charges) return;
  isUpdating.value = true;
  try {
    await spendCharges(props.inv, props.vaultItem, 1);
  } finally {
    isUpdating.value = false;
  }
}

async function recharge() {
  if (!props.inv || !props.vaultItem?.charges) return;
  isUpdating.value = true;
  try {
    localCharges.value = props.vaultItem.charges; // optimistic update
    await updateInventoryItem({ id: props.inv.id, update: { current_charges: props.vaultItem.charges } });
  } finally {
    isUpdating.value = false;
  }
}

// ── Item spells ───────────────────────────────────────────────────────────────

// The spells the item casts are in its rules (`mechanics.spells`, #1403): each with what a casting costs and the level it is cast at.
const itemSpellEntries = computed<ItemSpell[]>(() => {
  const { spells } = parseItemMechanics(props.vaultItem?.mechanics).value;
  return spells === undefined ? [] : spells;
});
const { data: itemSpellRows } = useSpellsByIds(() => (localIdentified.value ? itemSpellEntries.value.map((e) => e.spell_id) : []));
const itemSpells = computed(() =>
  itemSpellEntries.value
    .flatMap((entry) => {
      const spell = itemSpellRows.value.get(entry.spell_id);
      return spell ? [{ spell, entry }] : [];
    })
    .sort((x, y) => x.spell.level - y.spell.level || x.spell.name.localeCompare(y.spell.name)),
);

// The carrier's features offer the riders a cast spell's damage can take (#1409).
const { data: partyList } = useParty();
const carrier = computed(() => partyList.value?.find((m) => m.id === props.inv?.carried_by) ?? null);
const carrierFeatures = useCharacterFeatures(carrier);
const { cast, spendCharges, isCasting, putOn, pendingDamage, settleDamage } = useCastFromItem({
  features: () => carrierFeatures,
  charges: localCharges,
  spend: spendInventoryChargesOrTell,
  save: updateInventoryItem,
  remove: (id) => emit("consume", id), // the parent removes the row
});
const { confirm: confirmPutOn, dismiss: dismissPutOn, dialog: putOnDialog } = putOn;

function castBlock(_spell: Spell, entry: ItemSpell): string | null {
  if (!props.inv || !props.vaultItem) return "No carrier assigned";
  return castBlockedReason({ inventoryRow: props.inv, item: props.vaultItem, entry }, localCharges.value);
}

// The extra charges picked per spell, for an entry whose charges raise the level.
const extraBySpell = ref<Record<string, number>>({});
watch(() => props.inv?.id, () => { extraBySpell.value = {}; });

function extraMax(spell: Spell, entry: ItemSpell): number {
  return props.vaultItem ? maxExtraCharges(props.vaultItem, entry, spell, localCharges.value) : 0;
}

/** The pick, held to what the charges now allow. */
function extraFor(spell: Spell, entry: ItemSpell): number {
  return Math.min(extraBySpell.value[spell.id] ?? 0, extraMax(spell, entry));
}

function setExtra(spell: Spell, value: unknown) {
  extraBySpell.value = { ...extraBySpell.value, [spell.id]: Number(value) };
}

/** The cost shows on the button when casting spends charges: "Cast · 3 charges". */
function castLabel(spell: Spell, entry: ItemSpell): string {
  const cost = props.vaultItem ? castCost(props.vaultItem, entry, extraFor(spell, entry)) : 0;
  return cost > 0 ? `Cast · ${chargesText(cost)}` : "Cast";
}

function castButtonTitle(spell: Spell, entry: ItemSpell): string {
  if (props.vaultItem?.item_type === "scroll") return "Cast and consume scroll";
  const cost = props.vaultItem ? castCost(props.vaultItem, entry, extraFor(spell, entry)) : 0;
  return cost > 0 ? `Cast · spend ${chargesText(cost)} (${localCharges.value} remaining)` : "Cast (free use)";
}

/** "Cantrip", "Lvl 3", or "Lvl 3, cast at 5th level" when the item casts it above its own. */
function spellLevelText(spell: Spell, entry: ItemSpell): string {
  const own = spell.level === 0 ? "Cantrip" : `Lvl ${spell.level}`;
  return entry.level !== undefined && entry.level > spell.level ? `${own}, cast at ${ordinal(entry.level)} level` : own;
}

async function castSpell(spell: Spell, entry: ItemSpell) {
  if (!props.inv || !props.vaultItem) return;
  await cast({ inventoryRow: props.inv, item: props.vaultItem, spell, entry, extra: extraFor(spell, entry) });
}

defineExpose({ openSell });
</script>
