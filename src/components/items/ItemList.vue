<template>
  <div ref="containerRef" class="flex flex-col gap-4">
    <!-- Loading: the same auto-fill grid and EntityGridCard shape as the loaded
         list, so the cards do not jump when they land. -->
    <ListSkeleton
      v-if="isLoading"
      :variant="skeletonVariant"
      :columns="layout === 'rows' ? 1 : 'fill'"
      :count="12"
    />

    <EmptyState
      v-else-if="error"
      title="Could not load items"
      description="Something went wrong fetching the vault. Try again in a moment."
    >
      <template #icon><IconNavItemVault class="h-16 w-16" /></template>
    </EmptyState>

    <!-- Empty state -->
    <EmptyState
      v-else-if="!rows.length"
      title="No items found"
      :description="
        search || typeFilter || rarityFilter || sourceFilter || scopeFilter
          ? 'Try adjusting your filters.'
          : 'Add your first item to the vault.'
      "
    >
      <template #icon><IconNavItemVault class="h-16 w-16" /></template>
    </EmptyState>

    <!-- Grid, windowed: only the rows near the viewport are mounted. -->
    <EntityCollection
      v-else
      :items="rows"
      :item-key="itemKey"
      :layout="layout"
      :grid-columns="columns"
      :grid-row-estimate="GRID_ROW_PX"
      :ledger="LEDGER"
      ledger-actions="6.5rem"
    >
      <template #row="{ item }">
        <div
          class="contents"
          @pointerover="prefetchDetail(item.id)"
          @focusin="prefetchDetail(item.id)"
        >
          <BulkSelectableCard
            corner="top-right"
            :selected="selectedIds.has(item.id)"
            :selecting="selecting && !item.is_shared"
            @toggle="emit('toggle-select', item.id)"
          >
            <EntityListRow
              :to="`/vault/${item.id}`"
              :title="item.name"
              :subtitle="itemSubtitle(item)"
              :image-url="item.image_url"
              :fallback-icon="itemTypeIcon(item.item_type)"
              :tags="rowTags(item)"
              :cells="ledgerCells(item)"
            >
              <template v-if="!selecting" #actions>
                <AppButton
                  v-if="!item.is_shared"
                  :to="`/vault/${item.id}?edit=true`"
                  variant="ghost"
                  size="xs"
                  :icon="IconEdit"
                  label="Edit"
                  tooltip="Edit item"
                />
              </template>
            </EntityListRow>
          </BulkSelectableCard>
        </div>
      </template>
      <template #card="{ item }">
      <!--
        An item card is deliberately the leanest of the entity cards: the name
        rides the artwork in `#image-footer`, and the body carries only a quick
        stat line and tags. Items have far less to say at a glance than an NPC
        or a monster, and filling the body to match them would be padding.

        Wrapped in BulkSelectableCard (#875) for every card — but `selecting`
        is only ever true for the DM's own rows (`isUuid`); a library/reference
        row always gets `selecting: false` regardless of the list-wide mode, so
        it renders untouched and cannot be selected or re-scoped.
      -->
      <!-- `contents` keeps the grid layout as if this wrapper were absent. It
           exists to hear pointer/focus for the detail prefetch: EntityGridCard
           opens with a comment, so listeners passed to it do not fall through. -->
      <div
        class="contents"
        @pointerover="prefetchDetail(item.id)"
        @focusin="prefetchDetail(item.id)"
      >
      <!-- Art-free, the eyebrow owns the top-left and the tab the top-right, so the chip moves down. -->
      <BulkSelectableCard
        :corner="lowArt ? 'bottom-right' : 'top-left'"
        :selected="selectedIds.has(item.id)"
        :selecting="selecting && !item.is_shared"
        @toggle="emit('toggle-select', item.id)"
      >
        <EntityGridCard
          :to="`/vault/${item.id}`"
          :title="item.name"
          :image-url="item.image_url"
          :focal-point="item.image_focal_point"
          :placeholder="placeholderUrl('item')"
          :badge-text="ITEM_RARITY_LABELS[item.rarity]"
          :badge-class="RARITY_BG[item.rarity]"
          :eyebrow="ITEM_TYPE_LABELS[item.item_type]"
          :tab="rarityTab(item)"
        >
          <!-- Owned rows get Edit; shared rows say so and link through to the
               detail view's Clone action, which is the only way to change them. -->
          <template #actions-start="{ artFree }">
            <AppButton
              v-if="!item.is_shared && !selecting"
              :to="`/vault/${item.id}?edit=true`"
              variant="ghost"
              size="xs"
              :icon="IconEdit"
              label="Edit"
              :class="artFree ? 'max-md:min-h-11 max-md:px-3' : [
                CARD_OVERLAY_SCRIM,
                'text-white hover:text-white max-md:min-h-11 max-md:px-3',
                '[@media(hover:hover)]:opacity-0 transition-opacity group-hover:opacity-100',
              ]"
              tooltip="Edit item"
            />
            <!-- Nothing else lives in this corner: an owned row in select mode
                 leaves it to BulkSelectableCard's checkbox, and the row's book
                 is named in the body below, never over the picture. -->
          </template>

          <template #image-footer>
            <div class="flex items-end gap-1.5">
              <component
                :is="itemTypeIcon(item.item_type)"
                class="mb-px h-3.5 w-3.5 shrink-0 text-white/70"
              />
              <IconDocument
                v-if="item.has_content"
                class="mb-px h-3.5 w-3.5 shrink-0 text-white/70"
              />
              <span
                class="line-clamp-2 text-heading-xs font-bold leading-tight text-white transition-colors group-hover:text-primary/90"
              >
                {{ item.name }}
                <span v-if="item.base_count > 0" class="block text-caption font-normal text-white/70">Comes on {{ item.base_count }} kinds</span>
              </span>
            </div>
          </template>

          <!-- Art-free, the card draws the name; the book and the tags sit in the foot. -->
          <template #foot>
            <div class="flex flex-wrap items-center gap-1">
              <SourceBadge
                v-if="sourceLabelOf(item)"
                :source="sourceKey(item)"
                :title="item.source_title"
                class="max-w-full truncate"
              />
              <TagChips :tags="item.tags" :max="2" />
            </div>
          </template>

          <template #body="{ artFree }">
            <p v-if="artFree && item.requires_attunement" class="text-caption text-primary italic">
              Requires attunement
            </p>
            <div v-if="!artFree && sourceLabelOf(item)" class="flex items-center">
              <SourceBadge :source="sourceKey(item)" :title="item.source_title" class="max-w-full truncate" />
            </div>

            <!-- Damage / AC quick stat -->
            <div
              v-if="item.damage_rolls?.length || item.armor || item.charges"
              class="mt-auto flex items-center gap-3 pt-1"
            >
              <span v-if="item.damage_rolls?.length" class="text-caption text-muted-foreground">
                ⚔
                {{
                  item.damage_rolls
                    .map((r) => r.dice + (r.type ? " " + r.type : ""))
                    .join(" + ")
                }}
              </span>
              <span v-if="item.armor" class="text-caption text-muted-foreground">
                🛡 AC {{ armorText(item.armor) }}
              </span>
              <span v-if="item.charges" class="text-caption text-muted-foreground">
                ✦ {{ item.charges }} charges
              </span>
            </div>

            <div v-if="!artFree && item.tags.length" class="flex flex-wrap gap-1">
              <span
                v-for="tag in item.tags.slice(0, 4)"
                :key="tag"
                class="rounded bg-muted px-1 py-1 text-label text-muted-foreground"
              >
                {{ tag }}
              </span>
            </div>
          </template>
        </EntityGridCard>
      </BulkSelectableCard>
      </div>
      </template>
    </EntityCollection>
    <div ref="sentinelRef" />
  </div>
</template>

<script setup lang="ts">
import TagChips from "@/components/common/TagChips.vue";
import { armorText } from "@/lib/items/armorText";
import { computed, ref, type Component as VueComponent } from "vue";
import { useQueryClient } from "@tanstack/vue-query";
import { IconCaravan, IconCircle, IconCoins, IconComponent, IconDocument, IconEdit, IconFood, IconGem, IconGenerate, IconInventory, IconInvite, IconLightning, IconNavItemVault, IconPackage, IconPotion, IconScrollText, IconShield, IconSword, IconTool, IconWand } from '@/lib/icons';
import AppButton from "@/components/common/controls/AppButton.vue";
import { CARD_OVERLAY_SCRIM } from "@/components/common/controls/appButtonVariants";
import EntityGridCard from "@/components/common/entity/EntityGridCard.vue";
import SourceBadge from "@/components/common/entity/SourceBadge.vue";
import BulkSelectableCard from "@/components/common/list/BulkSelectableCard.vue";
import type { ItemBrowseRow, ItemType } from "@/types/item.types";
import { useSourceTitles } from "@/composables/library/useSourceTitles";
import { placeholderUrl } from "@/lib/placeholderFocalPoints";

const ITEM_TYPE_ICONS: Record<ItemType, VueComponent> = {
  weapon: IconSword,
  armor: IconShield,
  shield: IconShield,
  potion: IconPotion,
  wondrous_item: IconGenerate,
  ring: IconCircle,
  rod: IconWand,
  staff: IconWand,
  wand: IconWand,
  scroll: IconScrollText,
  ammunition: IconLightning,
  gear: IconInventory,
  tool: IconTool,
  vehicle: IconCaravan,
  trade_good: IconCoins,
  crafting_material: IconGem,
  provision: IconFood,
  art_object: IconGem,
  service: IconInvite,
  pack: IconPackage,
};

/** Row subtitle: "Weapon, Rare". */
function itemSubtitle(item: { item_type: ItemType; rarity: keyof typeof ITEM_RARITY_LABELS }): string {
  return `${ITEM_TYPE_LABELS[item.item_type]}, ${ITEM_RARITY_LABELS[item.rarity]}`;
}

/** Low art's ledger (frame 03): type, rarity as a tab, attunement, source. */
const LEDGER: readonly LedgerColumn[] = [
  { label: "Type", track: "9rem" },
  { label: "Rarity", track: "3rem" },
  { label: "Attunement", track: "6rem" },
  { label: "Source", track: "minmax(0,10rem)" },
];

function rarityTab(item: { rarity: ItemRarity }) {
  return { text: RARITY_LETTERS[item.rarity], label: "Rarity", toneClass: RARITY_BG[item.rarity], ink: "dark" as const };
}

function itemTypeIcon(type: ItemType): VueComponent {
  return ITEM_TYPE_ICONS[type] ?? IconComponent;
}
import { useServerInfiniteScroll } from "@/composables/useServerInfiniteScroll";
import { useItemBrowse } from "@/composables/items/useItemBrowse";
import { fetchResolvedItem, resolvedItemKey } from "@/composables/items/useItems";
import type { ItemScope } from "@/lib/items/itemScope";
import { ITEM_RARITY_LABELS, ITEM_TYPE_LABELS, RARITY_BG, RARITY_LETTERS } from "@/types/item.types";
import type { ItemRarity } from "@/types/item.types";
import { artFreeSkeleton, type LedgerCell, type LedgerColumn } from "@/components/common/list/ledger";
import { useLowArt } from "@/composables/useLowArt";
import EntityCollection from "@/components/common/list/EntityCollection.vue";
import EntityListRow from "@/components/common/entity/EntityListRow.vue";
import { useListLayout } from "@/composables/useListLayout";
import { useAutoFillColumns } from "@/composables/useGridColumns";
import EmptyState from "@/components/common/feedback/EmptyState.vue";
import ListSkeleton from "@/components/common/feedback/ListSkeleton.vue";

const {
  search,
  typeFilter,
  rarityFilter,
  sourceFilter,
  scopeFilter,
  selecting = false,
  selectedIds = new Set<string>(),
} = defineProps<{
  search: string;
  typeFilter: string;
  rarityFilter: string;
  sourceFilter: string;
  /** One `itemScopeOf` classification to show, or "" for everything usable
   *  in the active campaign (see `useItemsUiStore`'s `vaultFilterScope`). */
  scopeFilter: ItemScope | "";
  /** Bulk-selection mode is on (#875). Library/reference rows (non-UUID ids)
   *  never enter selection mode regardless of this flag — see the template. */
  selecting?: boolean;
  selectedIds?: ReadonlySet<string>;
}>();

/** A hover-prefetched detail stays fresh this long, so skimming a grid does not refetch it. */
const DETAIL_PREFETCH_STALE_MS = 30_000;

const emit = defineEmits<{ "toggle-select": [id: string] }>();

const queryClient = useQueryClient();

// A library item names its book by `source_document_key` ('grimoire-bundled');
// its `source` is only 'srd' or null. An own row typed its source by hand.
const { labelFor } = useSourceTitles();
const sourceKey = (item: ItemBrowseRow) => item.source_document_key ?? item.source;
const sourceLabelOf = (item: ItemBrowseRow) => labelFor(sourceKey(item), item.source_title);
function ledgerCells(item: ItemBrowseRow): LedgerCell[] {
  return [
    ITEM_TYPE_LABELS[item.item_type],
    { tab: rarityTab(item) },
    item.requires_attunement ? "Attunes" : null,
    sourceLabelOf(item),
  ];
}
function rowTags(item: ItemBrowseRow): string[] {
  const label = sourceLabelOf(item);
  return label ? [label, ...item.tags] : item.tags;
}

// Mirrors the track this grid used to declare:
// `repeat(auto-fill, minmax(11.25rem, 1fr))` with `gap-3`.
const GRID_MIN_WIDTH_REM = 11.25;
const GRID_GAP_REM = 0.75;
const containerRef = ref<HTMLElement | null>(null);
const columns = useAutoFillColumns(containerRef, GRID_MIN_WIDTH_REM, GRID_GAP_REM);
// The page header's toggle writes the same key.
const layout = useListLayout("items", "grid");
const { lowArt } = useLowArt();
const skeletonVariant = computed(() => {
  if (lowArt.value) return artFreeSkeleton(layout.value);
  return layout.value === "rows" ? "tiles" : "grid";
});
const itemKey = (item: { id: string }) => item.id;

// Row height before a row is measured (px), in the default Vellum theme:
// 2 border + 144 artwork (h-36) + 24 body padding (p-3) + 23 for the book line
// (the source badge plus gap-1; nearly every row names a book) + 19 for the tag
// chips (text-label 11px at line-height 1, plus py-1) = 212. A card with a stat
// line as well runs ~25px taller (pt-1, a 17px text-caption line, gap-1), one
// with neither ~19px shorter; rows are re-measured as they mount.
const GRID_ROW_PX = 212;
const {
  rows,
  selectableIds,
  sources,
  ready,
  isLoading,
  error,
  hasNextPage,
  isFetchingNextPage,
  fetchNextPage,
} = useItemBrowse(() => ({
  search,
  type: typeFilter,
  rarity: rarityFilter,
  source: sourceFilter,
  scope: scopeFilter,
}));

/**
 * `selectableIds` is every own row matching the filters (server-side, whichever
 * page it is on), so "Select all shown" never pre-ticks a library/reference row
 * and never misses one that has not scrolled in yet. `ready` is false while the
 * first page of the current filters is still loading, so the view does not prune
 * a selection against an empty stand-in.
 */
defineExpose({ selectableIds, sources, ready });

// Warm the detail route's cache before the click lands (#972).
function prefetchDetail(id: string) {
  void queryClient.prefetchQuery({
    queryKey: resolvedItemKey(id),
    queryFn: () => fetchResolvedItem(id),
    staleTime: DETAIL_PREFETCH_STALE_MS,
  });
}

// The sentinel asks for the next server page; scroll depth is restored on return
// from a detail.
const { sentinelRef } = useServerInfiniteScroll({
  scrollKey: "items",
  loadedCount: () => rows.value.length,
  ready, hasNextPage, isFetchingNextPage, fetchNextPage,
});
</script>
