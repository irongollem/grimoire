<template>
  <div class="space-y-6 pb-8">
    <!-- ═══ TOP ROW: Paper doll + Coin purse ═══ -->
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <PlayerPaperDoll
        :equipped-items="equippedItems"
        :other-equipped="otherEquipped"
        :attuned-items="attunedItems"
        :equipped-weight="equippedWeight"
        :has-member="!!member"
        :can-equip-slot="slotCanEquip"
        :doll="doll"
        :member-name="member?.name ?? 'Character'"
        :action="dollControl"
        :is-ask-pending="isDollAskPending"
        :has-portrait="!!member?.portrait_url"
        :is-making-doll="isMakingDoll"
        :doll-error="dollError"
        @open-slot="openSlot"
        @open-detail="openDetail"
        @make-doll="onMakeDoll"
        @ask-doll="onAskDoll"
        @withdraw-doll="onWithdrawDoll"
      />
      <PlayerCoinPurse
        :has-member="!!member"
        :member-coins="memberCoins"
        :show-coin-drop="showCoinDrop"
        :coin-drop="coinDrop"
        :coin-drop-has-value="coinDropHasValue"
        :coin-drop-over-limit="coinDropOverLimit"
        :show-coin-give="showCoinGive"
        :coin-give="coinGive"
        :coin-give-to="coinGiveTo"
        :coin-give-recipients="coinGiveRecipients"
        :coin-give-can-send="coinGiveCanSend"
        :coin-give-leaves="coinGiveLeaves"
        :coin-give-label="coinGiveLabel"
        @adjust-currency="adjustCurrency"
        @set-currency="setCurrency"
        @open-drop="openCoinDrop"
        @cancel-drop="showCoinDrop = false"
        @submit-drop="submitCoinDrop"
        @update-drop="(coins) => { coinDrop = coins }"
        @open-give="openCoinGive"
        @cancel-give="showCoinGive = false"
        @submit-give="submitCoinGive"
        @update-give="(coins) => { coinGive = coins }"
        @update-give-to="(id) => { coinGiveTo = id }"
      />
    </div>

    <!-- ═══ CARRY WEIGHT ═══ -->
    <PlayerCarryWeight
      :has-member="!!member"
      :show-burden="encumbranceOn"
      :burden-picture="burdenDollPicture"
      :burden-level="burdenLevel"
      :carry-trait-name="carryTraitName"
      :total-carried-weight="totalCarriedWeight"
      :effective-capacity="effectiveCapacity"
      :carry-percent="carryPercent"
      :carry-color="carryColor"
      :encumbered-threshold="encumberedThreshold"
      :heavy-threshold="heavyThreshold"
      :encumbered-marker-pct="encumberedMarkerPct"
      :heavy-marker-pct="heavyMarkerPct"
      :editing-capacity="editingCapacity"
      :capacity-draft="capacityDraft"
      :has-capacity-override="member?.carry_capacity_override != null"
      :capacity-override="member?.carry_capacity_override ?? null"
      @open-capacity="openCapacityEdit"
      @save-capacity="onSaveCapacity"
      @reset-capacity="resetCapacity"
      @cancel-capacity="editingCapacity = false"
      @update-capacity-draft="(v) => { capacityDraft = v }"
    />

    <!-- ═══ SEARCH ═══ -->
    <div class="flex items-center gap-2">
      <div class="min-w-0 max-w-80 flex-1">
        <AppInput
          v-model="packUi.characterPackSearch"
          type="search"
          size="body-xs"
          :placeholder="`Find in ${packOwner}…`"
          :aria-label="`Find in ${packOwner}`"
          autocomplete="off"
        />
      </div>
      <AppButton
        v-if="packUi.characterPackHasActiveFilters"
        variant="link"
        size="inline-xs"
        label="Clear"
        @click="packUi.resetCharacterPackFilters()"
      />
    </div>
    <p v-if="nothingMatches" class="text-body text-muted-foreground italic">
      Nothing in {{ packOwner }} matches “{{ packUi.characterPackSearch.trim() }}”.
    </p>

    <!-- ═══ INVENTORY GRID (containers + stored + stash) ═══ -->
    <!-- While searching the drag handles go: a reorder of only the rows on screen would renumber them over the hidden ones. -->
    <div class="space-y-6" :class="{ '[&_.drag-handle]:invisible': searchVisible }">
    <PlayerInventoryGrid
      :backpack-items="shown(backpackItems)"
      :backpack-weight="backpackWeight"
      :belt-items="shown(beltItems)"
      :belt-weight="beltWeight"
      :custom-containers="shown(customContainers)"
      :stored-items="shown(mergedStoredItems)"
      :party-stash="shown(partyStash)"
      :show-stash="showStash"
      :searching="searchVisible !== null"
      :party-members="partyMembers ?? []"
      :give-recipients="activeParty ?? []"
      :all-containers="allContainers"
      :all-items="allItems"
      :catalogue="catalogue ?? []"
      :resolved-member-id="resolvedMemberId"
      :show-container-picker="showContainerPicker"
      :container-picker-search="containerPickerSearch"
      :container-candidates="containerCandidates"
      :items-in-container="(cid: string) => shown(itemsInContainer(cid))"
      :container-weight="containerWeight"
      :weight-per-unit="invWeightPerUnit"
      @toggle-container-picker="showContainerPicker = !showContainerPicker; containerPickerSearch = ''"
      @close-container-picker="showContainerPicker = false"
      @update-container-search="(v) => { containerPickerSearch = v }"
      @promote-container="promoteToContainer"
      @use-as-item="makePlainItem"
      @add-to-location="addToLocation"
      @move="moveItem"
      @give="giveItem"
      @remove="removeItem"
      @adjust-qty="adjustQty"
      @drop-to-chat="dropItemToChat"
      @split-stack="splitStack"
      @open-detail="openDetail"
      @sell-item="openDetailWithSell"
      @reorder="handleReorder"
    />
    </div>

    <p v-if="!showStash" class="text-body text-muted-foreground">
      Party stash · {{ partyStash.length }} {{ partyStash.length === 1 ? "thing" : "things" }}
      <RouterLink to="/party" class="text-primary hover:opacity-80">Open on the Party page →</RouterLink>
    </p>

    <!-- ═══ ADD ITEM (floating form) ═══ -->
    <PlayerAddItemPanel
      :all-items="catalogue ?? []"
      :add="addItem"
    />

    <!-- Item detail panel -->
    <ItemDetailPanel
      ref="detailPanel"
      :inv="selectedInv"
      :vault-item="selectedVaultItem"
      :attuned-count="attunedItems.length"
      :can-identify="auth.isDM && !tableUi.playingAs"
      :catalogue-busy="catalogueBusy"
      :equip-options="selectedEquipOptions"
      @close="selectedInv = null"
      @unequip="unequipOpenItem"
      @equip="equipSelected"
      @drop-to-chat="dropSelectedToChat"
      @given="selectedInv = null"
      @sell="handleSell"
      @consume="handleConsume"
    >
      <template #catalogue-actions>
        <InventoryCatalogueActions
          v-if="catalogueTarget"
          :key="catalogueTarget.id"
          :item="catalogueTarget"
          :catalogue="catalogue ?? []"
          :can-generate="campaign.canGenerate"
          @busy="catalogueBusy = $event"
          @linked="onCatalogueLinked"
        />
      </template>
    </ItemDetailPanel>

    <!-- Slot assignment modal -->
    <PlayerSlotEquipModal
      :slot="slotModal"
      :slot-item="slotModal ? slotItem(slotModal) : null"
      :candidates="slotModal ? candidatesForSlot(slotModal) : []"
      @equip="(item) => slotModal && equipToSlot(item, slotModal)"
      @unequip="slotModal && unequipSlot(slotModal)"
      @close="slotModal = null"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, nextTick, watch } from "vue";
import { useAuthStore } from "@/stores/auth";
import { useTableUiStore } from "@/aiTable/public/table";
import { useParty } from "@/composables/party/useParty";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { provideCharacterRuleset } from "@/composables/rules/useRuleset";
import { useDollArt } from "@/composables/party/useDollArt";
import { burdenPicture } from "@/lib/paperDoll/dollStack";
import { dollAction } from "@/lib/paperDoll/dollAction";
import { useAiCredits } from "@/composables/ai/useAiCredits";
import { useCharacterDoll, useCharacterDollCost } from "@/composables/party/useCharacterDoll";
import { useCampaignStore } from "@/stores/campaign";
import { usePartyInventory } from "@/composables/items/usePartyInventory";
import { usePlayerItemProjection } from "@/composables/items/useItems";
import { usePlayerItemPicker } from "@/composables/items/usePlayerItemPicker";
import { useStoredItemRefs } from "@/composables/items/useStoredItemRefs";
import { useItemsByIds } from "@/composables/items/useItemsByIds";
import { useToast } from "@/composables/useToast";
import { useInventorySlots } from "@/composables/items/useInventorySlots";
import { useInventoryMutations } from "@/composables/items/useInventoryMutations";
import { useGiveInventoryItem } from "@/composables/items/useGiveInventory";
import { useCharacterPurse } from "@/composables/items/useCharacterPurse";
import { inventoryItemRef } from "@/lib/itemRef";
import { uniqueCatalogueMatch } from "@/lib/items/itemCatalogueNames";
import { visiblePackRows } from "@/lib/inventory/packSearch";
import { usePartyUiStore } from "@/stores/ui/party";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { extradimensionalCheck, itemWeightMap, packSlices, packWeights, stashRows } from "@/lib/inventory/pack";
import { useIsRuleEnabled } from "@/composables/rules/useOptionalRules";
import { ENCUMBRANCE_RULE } from "@/systems/dnd5e/optionalRules/encumbranceEffects";
import { equipSlotOptions, type EquipOption } from "@/components/inventory/itemDetailSummary";
import { inventoryItemWeight, inventoryItemWeightPerUnit } from "@/rules/inventoryWeight";
import type { InventorySlot, PartyInventoryItem } from "@/types/inventory.types";
import type { Item } from "@/types/item.types";
import type { PartyMember } from "@/types/party.types";
import ItemDetailPanel from "@/components/inventory/ItemDetailPanel.vue";
import { provideRowLoot } from "@/components/inventory/rowLoot";
import InventoryCatalogueActions from "@/components/inventory/InventoryCatalogueActions.vue";
import PlayerPaperDoll from "@/components/player/PlayerPaperDoll.vue";
import PlayerCoinPurse from "@/components/player/PlayerCoinPurse.vue";
import PlayerCarryWeight from "@/components/player/PlayerCarryWeight.vue";
import PlayerInventoryGrid from "@/components/player/PlayerInventoryGrid.vue";
import PlayerAddItemPanel from "@/components/player/PlayerAddItemPanel.vue";
import PlayerSlotEquipModal from "@/components/player/PlayerSlotEquipModal.vue";

/**
 * One character's pack: paper doll, purse, carry weight, belt, backpack, containers and
 * the party stash. The player's own Inventory page mounts it, and so does the DM's
 * Inventory tab on the character page (without the stash, which the Party page shows
 * for the whole party).
 */
const { memberId, showStash = true } = defineProps<{
  memberId: string | null;
  showStash?: boolean;
}>();

const auth = useAuthStore();
const tableUi = useTableUiStore();
const { data: partyMembers } = useParty();
// Give targets only: a fallen or retired character still owns a sheet and a pack, so the lookups keep the full party.
const { data: activeParty } = useActiveParty();
const { data: inventory } = usePartyInventory();
// `catalogue` is what the add pickers offer, slim (#972); `allItems` is what a carried row
// resolves in (#961), so a character keeps its weight and details after an edition or
// book change. The DM (the character tab on /party/:id) reads exactly the carried ids
// unmasked: the player projection hides an unidentified item's description and an
// unrevealed curse from every campaign member, the DM included, which would hide the
// very reveal toggle this tab exists to offer. A player resolves through that gated
// projection, with library ids read by id. Same split as `useArmorClass`.
const { data: catalogue } = usePlayerItemPicker();
const inventoryRefs = computed(() => (inventory.value ?? []).map(inventoryItemRef));
const { items: dmItems } = useStoredItemRefs(() => (auth.isDM ? inventoryRefs.value : []));
const { data: projection } = usePlayerItemProjection(() => ({ enabled: !auth.isDM }));
const { items: playerItems } = useStoredItemRefs(() => (auth.isDM ? [] : inventoryRefs.value), projection);
const allItems = computed(() => (auth.isDM ? dmItems.value : playerItems.value));
const toast = useToast();

// The DM hands a row out with "Give to…" (#1437 t7).
const itemsByRef = computed(() => new Map(allItems.value.map((it) => [it.id, it] as const)));
provideRowLoot((row) => itemsByRef.value.get(inventoryItemRef(row) ?? ""));

const resolvedMemberId = computed(() => memberId);
const member = computed<PartyMember | null>(
  () => partyMembers.value?.find((m) => m.id === memberId) ?? null,
);

// ── Inventory slices and weight ────────────────────────────────────────────────
const slices = computed(() => packSlices(inventory.value ?? [], memberId));
const myItems = computed(() => slices.value.items);
const partyStash = computed(() => stashRows(inventory.value ?? []));
const equippedItems = computed(() => slices.value.equipped);
const otherEquipped = computed(() => slices.value.otherEquipped);
const beltItems = computed(() => slices.value.belt);
const backpackItems = computed(() => slices.value.backpack);
const mergedStoredItems = computed(() => slices.value.stored);
const attunedItems = computed(() => slices.value.attuned);
const customContainers = computed(() => slices.value.containers);
const allContainers = customContainers;
const itemsInContainer = (cid: string) => slices.value.itemsIn(cid);

// ── Search ─────────────────────────────────────────────────────────────────────
// Narrows only what the lists show: the weights, the doll and the purse keep counting the whole pack.
const packUi = usePartyUiStore();
const searchVisible = computed(() => visiblePackRows(inventory.value ?? [], packUi.characterPackSearch));
function shown(list: PartyInventoryItem[]): PartyInventoryItem[] {
  const visible = searchVisible.value;
  return visible ? list.filter((r) => visible.has(r.id)) : list;
}
// The player reads "your pack"; the DM on a character's tab reads whose it is.
const packOwner = computed(() =>
  auth.isDM && !tableUi.playingAs && member.value ? `${member.value.name}'s pack` : "your pack",
);
const nothingMatches = computed(() => {
  const visible = searchVisible.value;
  if (!visible) return false;
  const lists = [slices.value.backpack, slices.value.belt, slices.value.containers, slices.value.stored, showStash ? partyStash.value : []];
  return !lists.some((list) => list.some((r) => visible.has(r.id)));
});

const weightMap = computed(() => itemWeightMap(allItems.value));
const invWeight = (inv: PartyInventoryItem) => inventoryItemWeight(inv, weightMap.value);
const invWeightPerUnit = (inv: PartyInventoryItem) => inventoryItemWeightPerUnit(inv, weightMap.value);

const weights = computed(() =>
  packWeights(slices.value, invWeight, extradimensionalCheck(allItems.value)),
);
const equippedWeight = computed(() => weights.value.equipped);
const beltWeight = computed(() => weights.value.belt);
const backpackWeight = computed(() => weights.value.backpack);
const totalCarriedWeight = computed(() => weights.value.total);
const containerWeight = (cid: string) => weights.value.containerContents.get(cid) ?? 0;

// ── Purse, capacity, burden ────────────────────────────────────────────────────
const {
  carryTraitName,
  effectiveCapacity,
  carryPercent,
  carryColor,
  encumberedThreshold,
  heavyThreshold,
  encumberedMarkerPct,
  heavyMarkerPct,
  burdenLevel,
  editingCapacity,
  capacityDraft,
  openCapacityEdit,
  onSaveCapacity,
  resetCapacity,
  memberCoins,
  adjustCurrency,
  setCurrency,
  showCoinDrop,
  coinDrop,
  coinDropHasValue,
  coinDropOverLimit,
  openCoinDrop,
  submitCoinDrop,
  showCoinGive,
  coinGive,
  coinGiveTo,
  coinGiveRecipients,
  coinGiveCanSend,
  coinGiveLeaves,
  coinGiveLabel,
  openCoinGive,
  submitCoinGive,
} = useCharacterPurse(member, totalCarriedWeight);

// The burden tier (its name, picture, bands and colour) belongs to the Encumbrance variant: the weight and the capacity show either way.
const encumbranceOn = useIsRuleEnabled(ENCUMBRANCE_RULE);

// ── Paper doll (#975) ──────────────────────────────────────────────────────────
const campaign = useCampaignStore();
const { dollFor } = useDollArt(() => (member.value ? [member.value] : []));
const doll = computed(() => (member.value ? dollFor(member.value) : null));
const burdenDollPicture = computed(() =>
  doll.value ? burdenPicture(doll.value.art, doll.value.outfit, burdenLevel.value) : null,
);
const {
  isGenerating: isMakingDoll,
  error: dollError,
  make: makeDoll,
  ask: askDoll,
  clearAsk: clearDollAsk,
  isAskPending,
} = useCharacterDoll();
const { affordable: canAfford } = useAiCredits();
const dollCost = useCharacterDollCost();
// A player with credits makes their own doll; one without asks their DM, who
// draws it from theirs. A DM may draw any character's doll unasked.
const dollControl = computed(() => {
  const m = member.value;
  if (!m || !campaign.canGenerate) return dollAction({ isOwner: false, isDm: false, affordable: true, asked: false, hasDoll: false });
  return dollAction({
    isOwner: m.owner_user_id !== null && m.owner_user_id === auth.user?.id,
    isDm: auth.isDM,
    affordable: canAfford(dollCost.value),
    asked: !!m.doll_requested_at,
    hasDoll: doll.value?.art.source === "character",
  });
});
const isDollAskPending = computed(() => (member.value ? isAskPending(member.value.id) : false));
/** Start generation for the seated character, if present; progress and errors live in useCharacterDoll. */
function onMakeDoll() {
  if (member.value) void makeDoll(member.value.id);
}
/** Ask the DM for a doll for the seated character, if present. */
function onAskDoll() {
  if (member.value) void askDoll(member.value.id);
}
/** Clear the seated character's doll request, if present. */
function onWithdrawDoll() {
  if (member.value) void clearDollAsk(member.value.id);
}

// Items are table rules: the item pickers and the weapon block read the campaign's
// edition when this character is seated here, and fall back to the character's own when
// it is not. Weapon mastery is a build rule and always reads the character's edition.
// The scope is provided for those two reads; slots and mutations read no edition.
provideCharacterRuleset(() => member.value);

// ── Giving a row to another character (#1112) ──────────────────────────────────
// Always the RPC: a player may not write another pack with a plain update.
const { mutate: giveInventoryItem } = useGiveInventoryItem();
function giveItem(item: PartyInventoryItem, toMemberId: string, quantity: number | null) {
  giveInventoryItem({ itemId: item.id, toMemberId, ...(quantity !== null ? { quantity } : {}) });
}

// ── Item detail panel ──────────────────────────────────────────────────────────
const selectedInv = ref<PartyInventoryItem | null>(null);
const detailPanel = ref<InstanceType<typeof ItemDetailPanel> | null>(null);
const catalogueBusy = ref(false);
const catalogueTarget = computed(() => {
  const row = selectedInv.value;
  if (!auth.isDM || tableUi.playingAs || !row || row.campaign_id !== campaign.activeCampaignId) return null;
  return inventoryItemRef(row) ? null : row;
});
watch(() => catalogueTarget.value?.id, () => { catalogueBusy.value = false; });

function onCatalogueLinked(row: PartyInventoryItem) {
  if (selectedInv.value?.id === row.id && campaign.activeCampaignId === row.campaign_id) selectedInv.value = row;
}

// Older starting gear may only carry a name. Recover a clear public, mundane
// match on open; a name alone cannot grant access to a private vault record.
const selectedLibraryMatch = computed(() => {
  const inv = selectedInv.value;
  if (!inv?.is_identified || inventoryItemRef(inv)) return null;
  const match = uniqueCatalogueMatch(inv.name, catalogue.value ?? []);
  return match?.is_shared && match.rarity === "mundane" ? match.id : null;
});
const { data: selectedLibraryItems } = useItemsByIds(() => [selectedLibraryMatch.value]);

const selectedVaultItem = computed<Item | null>(() => {
  const ref = selectedInv.value ? inventoryItemRef(selectedInv.value) : null;
  if (ref) return allItems.value.find((it) => it.id === ref) ?? null;
  const match = selectedLibraryMatch.value;
  return match ? selectedLibraryItems.value.get(match) ?? null : null;
});

function openDetail(inv: PartyInventoryItem) {
  selectedInv.value = inv;
}

async function openDetailWithSell(inv: PartyInventoryItem) {
  selectedInv.value = inv;
  await nextTick();
  detailPanel.value?.openSell();
}

// ── Slot composable ────────────────────────────────────────────────────────────
const {
  slotModal,
  slotItem,
  candidatesForSlot,
  slotCanEquip,
  openSlot,
  unequipSelected,
  equipToSlot,
  unequipSlot,
} = useInventorySlots({ equippedItems, myItems, allItems, catalogue: computed(() => catalogue.value), selectedInv });

// Where the open item can be equipped. Only the player's own carried items, never the
// party stash or an item already worn (that one offers Unequip instead).
const selectedEquipOptions = computed<EquipOption[]>(() => {
  const inv = selectedInv.value;
  if (!inv || inv.location === "equipped" || !inv.carried_by || inv.carried_by !== resolvedMemberId.value) return [];
  return equipSlotOptions(
    selectedVaultItem.value,
    (slot) => slotItem(slot) !== null,
    (slot) => candidatesForSlot(slot).some((c) => c.id === inv.id),
  );
});

async function unequipOpenItem() {
  try {
    await unequipSelected();
  } catch (error) {
    toast.error(toast.fromError(error, "Couldn't unequip that."));
  }
}

async function equipSelected(slot: InventorySlot) {
  const inv = selectedInv.value;
  if (!inv) return;
  try {
    await equipToSlot(inv, slot);
    selectedInv.value = null;
  } catch (error) {
    toast.error(toast.fromError(error, "Couldn't equip that."));
  }
}

async function dropSelectedToChat() {
  const inv = selectedInv.value;
  if (!inv) return;
  try {
    await dropItemToChat(inv);
  } catch (error) {
    toast.error(toast.fromError(error, "Couldn't drop that to the chat."));
    return;
  }
  // dropItemToChat asks first and removes the row only on yes: close the panel
  // only if the item is actually gone, so a cancelled prompt leaves it open.
  if (!(inventory.value ?? []).some((i) => i.id === inv.id)) selectedInv.value = null;
}

// ── Mutation composable ────────────────────────────────────────────────────────
const {
  showContainerPicker,
  containerPickerSearch,
  containerCandidates,
  promoteToContainer,
  makePlainItem,
  adjustQty,
  moveItem,
  handleReorder,
  removeItem,
  dropItemToChat,
  splitStack,
  addToLocation,
  addItem,
  handleConsume,
  handleSell,
} = useInventoryMutations({
  resolvedMemberId,
  member,
  myItems,
  allItems,
  partyMembers: computed(() => partyMembers.value),
  selectedInv,
});
</script>
