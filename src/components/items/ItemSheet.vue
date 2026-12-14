<template>
  <div class="relative flex flex-col gap-6">
    <!-- Low art (#1179, frame 04): the picture column goes, what sat under it becomes a fact line,
         the Identified/Mundane tabs become two Portrait buttons, rarity hangs as a tab. -->
    <template v-if="lowArt">
      <BookmarkTab
        :text="RARITY_LETTERS[shown.rarity]"
        label="Rarity"
        :tone-class="RARITY_BG[shown.rarity]"
        ink="dark"
      />
      <SheetFactLine class="pr-10">
        <span class="font-semibold">{{ ITEM_TYPE_LABELS[shown.item_type] }}</span>
        <span v-if="shown.subtype" class="text-muted-foreground">{{ shown.subtype }}</span>
        <span class="font-bold" :class="RARITY_TEXT[shown.rarity]">{{ ITEM_RARITY_LABELS[shown.rarity] }}</span>
        <span v-if="shown.weight" class="text-muted-foreground">{{ shown.weight }}</span>
        <span v-if="displayCost" class="text-muted-foreground">{{ displayCost }}</span>
        <span v-if="!playerView" class="text-muted-foreground">{{ scopeLabel }}</span>
        <TagChip v-for="tag in shown.tags" :key="tag">{{ tag }}</TagChip>
        <PortraitOnRequest :src="shown.image_url" :alt="shown.name" label="Identified" />
        <PortraitOnRequest :src="shown.mundane_image_url" :alt="`${shown.name}, unidentified`" label="Mundane" />
      </SheetFactLine>
    </template>
    <div class="grid grid-cols-1 gap-6" :class="{ 'lg:grid-cols-[18.75rem_1fr]': !lowArt && !reader }">
      <!-- Left: image(s) -->
      <div v-if="!lowArt" class="flex flex-col gap-3">
        <!-- Tabbed art (identified / mundane) when both exist; otherwise single image -->
        <template v-if="shown.image_url && shown.mundane_image_url">
          <div class="flex border-b border-border mb-1">
            <button
              v-for="tab in (['identified', 'mundane'] as const)"
              :key="tab"
              class="px-3 py-1.5 text-label-lg font-semibold border-b-2 transition-colors capitalize"
              :class="sheetArtTab === tab
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'"
              @click="sheetArtTab = tab"
            >{{ tab }}</button>
          </div>
          <div class="rounded-lg overflow-hidden" :class="pictureWidth" style="aspect-ratio: 2/3; max-height: 75vh">
            <FocalImage
              record
              :src="sheetArtTab === 'identified' ? shown.image_url : shown.mundane_image_url"
              :focal-point="sheetArtTab === 'identified' ? shown.image_focal_point : shown.mundane_image_focal_point"
              format="portrait"
              :lightbox="true"
              class="h-full"
              ai-badge="right"
            />
          </div>
        </template>
        <div
          v-else
          class="rounded-lg overflow-hidden"
          :class="pictureWidth"
          style="aspect-ratio: 2/3; max-height: 75vh"
        >
          <FocalImage
            record
            :src="shown.image_url"
            :focal-point="shown.image_focal_point"
            format="portrait"
            :lightbox="true"
            :placeholder="placeholderUrl('item')"
            class="h-full"
            ai-badge="right"
          />
        </div>
        <!-- Rarity badge -->
        <div
          class="rounded-lg border bg-card p-3 flex flex-col gap-1.5 font-stat text-base"
          :style="{ borderColor: rarityTint }"
        >
          <div class="flex justify-between">
            <span class="text-muted-foreground">Type</span>
            <span class="font-bold">{{
              ITEM_TYPE_LABELS[shown.item_type]
            }}</span>
          </div>
          <div v-if="shown.subtype" class="flex justify-between">
            <span class="text-muted-foreground">Subtype</span>
            <span class="font-bold">{{ shown.subtype }}</span>
          </div>
          <div class="flex justify-between">
            <span class="text-muted-foreground">Rarity</span>
            <span
              class="font-bold"
              :class="RARITY_TEXT[shown.rarity]"
              >{{ ITEM_RARITY_LABELS[shown.rarity] }}</span
            >
          </div>
          <div v-if="shown.weight" class="flex justify-between">
            <span class="text-muted-foreground">Weight</span>
            <span>{{ shown.weight }}</span>
          </div>
          <div v-if="displayCost" class="flex justify-between">
            <span class="text-muted-foreground">Cost</span>
            <span>{{ displayCost }}</span>
          </div>
          <div v-if="!playerView" class="flex justify-between">
            <span class="text-muted-foreground">Scope</span>
            <span class="font-bold">{{ scopeLabel }}</span>
          </div>
        </div>
        <TagChips :tags="shown.tags" />
      </div>

      <!-- Right: details -->
      <div class="flex flex-col gap-4">
        <!-- Arcane focus -->
        <div v-if="shown.is_arcane_focus" class="font-stat text-base text-muted-foreground italic">
          Can be used as an arcane focus
        </div>

        <!-- Attunement -->
        <div
          v-if="shown.requires_attunement"
          class="font-stat text-base text-primary italic"
        >
          {{ attunementText(shown.attunement_requirements) }}
        </div>

        <!-- Which items it comes on; picking one previews the item held on it -->
        <ItemComesOn v-if="isEntryWithBases" v-model:picked="previewBaseId" :bases="props.item.bases!" />

        <!-- Weapon stats -->
        <div
          v-if="shown.damage_rolls?.length || shown.weapon_range"
          class="rounded-lg border border-border bg-card/50 p-3 flex flex-col gap-1"
        >
          <h3
            class="text-eyebrow font-bold text-muted-foreground"
          >
            Weapon
          </h3>
          <p v-if="shown.damage_rolls?.length" class="font-stat text-base">
            {{ shown.damage_rolls.map((r) => `${r.dice} ${r.type}`).join(" + ")
            }}<span v-if="shown.versatile_damage" class="text-muted-foreground">
              ({{ shown.versatile_damage }} two-handed)</span
            >
          </p>
          <p
            v-if="shown.weapon_range"
            class="font-stat text-sm text-muted-foreground"
          >
            Range: {{ shown.weapon_range }}
          </p>
          <p
            v-if="shown.properties?.length"
            class="font-stat text-sm text-muted-foreground capitalize"
          >
            {{ shown.properties.join(", ") }}
          </p>
          <!-- Weapon mastery — 2024 campaigns only (gate is internal to the badge) -->
          <WeaponMasteryBadge :mastery="shown.mastery" variant="block" />
        </div>

        <!-- Armor -->
        <div
          v-if="shown.armor || armorNote"
          class="rounded-lg border border-border bg-card/50 p-3 flex flex-col gap-1"
        >
          <h3
            class="text-eyebrow font-bold text-muted-foreground"
          >
            Armor Class
          </h3>
          <p v-if="shown.armor" class="font-stat text-base">{{ armorText(shown.armor) }}</p>
          <p v-else class="text-body text-muted-foreground italic">{{ armorNote }}</p>
          <p v-for="line in armorDemands(shown.armor)" :key="line" class="text-body text-foreground">{{ line }}</p>
        </div>

        <!-- What it does while held. A player is given these only for an item they have identified, so nothing here is withheld by this view. -->
        <div
          v-if="effectLines.length > 0"
          class="rounded-lg border border-border bg-card/50 p-3 flex flex-col gap-1"
        >
          <h3 class="text-eyebrow font-bold text-muted-foreground">
            Effects
          </h3>
          <ul class="flex flex-col gap-0.5 text-body text-foreground">
            <li v-for="(line, i) in effectLines" :key="`${i}:${line}`">{{ line }}</li>
          </ul>
        </div>

        <!-- Charges / Quantity -->
        <div
          v-if="shown.charges"
          class="rounded-lg border border-border bg-card/50 p-3 flex flex-col gap-1"
        >
          <h3
            class="text-eyebrow font-bold text-muted-foreground"
          >
            {{ shown.item_type === "ammunition" ? "Quantity" : "Charges" }}
          </h3>
          <p class="font-stat text-base">
            {{ shown.charges
            }}<span v-if="shown.item_type !== 'ammunition'"> charges</span
            ><span v-if="shown.recharge"> · {{ formatItemRecharge(shown.recharge) }}</span>
          </p>
        </div>

        <!-- Mundane description (pre-identification) — DM only -->
        <div v-if="shown.mundane_description" class="flex flex-col gap-1 rounded-lg border border-border bg-card/50 p-3">
          <h3 class="text-eyebrow font-bold text-muted-foreground">
            Mundane Description
            <span class="normal-case font-fell font-normal text-muted-foreground/60">(shown before identification)</span>
          </h3>
          <RichTextViewer :content="shown.mundane_description" />
        </div>

        <!-- Description -->
        <div class="flex flex-col gap-1">
          <h3
            class="text-label-lg font-bold text-primary uppercase"
          >
            Description
          </h3>
          <RichTextViewer :content="shown.description" />
        </div>

        <!-- Written contents + player entries -->
        <ItemDocumentSection
          :item="documentItem"
          :campaign-id="activeCampaignId"
          :can-write-entries="!reader && canWriteEntries"
          :author-party-member-id="authorPartyMemberId"
          :can-moderate="!playerView"
          :read-only="reader"
        />

        <!-- Curse (DM always sees it; players never see it from this template view) -->
        <div
          v-if="shown.curse_description && !playerView"
          class="rounded-lg border border-destructive/30 bg-destructive/5 p-4 flex flex-col gap-3"
        >
          <h3 class="text-label-lg font-bold text-destructive uppercase">
            Curse
          </h3>
          <RichTextViewer :content="shown.curse_description" />
        </div>

        <div
          v-if="sourceLabel"
          class="font-stat text-sm text-muted-foreground italic"
        >
          <a
            v-if="shown.source_url"
            :href="shown.source_url"
            target="_blank"
            rel="noopener noreferrer"
            class="hover:text-foreground hover:underline transition-colors"
            >{{ sourceLabel }}</a
          >
          <span v-else>{{ sourceLabel }}</span>
        </div>
      </div>
    </div>

    <!-- The clues the canon placed in this item: a letter, a locket (#1258 item 30). DM only; a library item has no row. -->
    <CanonHere v-if="!reader && !playerView && isUuid(entryId)" kind="item" :id="entryId" />

    <!-- Who carries it, who seeks it, whose relic it is (DM only; #1084). A library item has no row to tie to. -->
    <ConnectionsSection
      v-if="!reader && !playerView && isUuid(entryId)"
      :subject="{ kind: 'item', id: entryId }"
      :subject-name="shown.name"
    />

    <!-- Contained in loot tables (DM only) -->
    <div v-if="!reader && !playerView && containedIn.length" class="flex flex-col gap-2">
      <h3 class="text-label-lg font-bold text-muted-foreground uppercase">
        Contained In
      </h3>
      <div class="flex flex-wrap gap-1.5">
        <TagChip
          v-for="table in containedIn"
          :key="table.id"
          :to="`/loot-tables/${table.id}`"
        >
          <IconPackage class="h-2.5 w-2.5 shrink-0" />{{ table.name }}
        </TagChip>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { attunementText } from "@/lib/items/attunementText";
import TagChip from "@/components/common/TagChip.vue";
import TagChips from "@/components/common/TagChips.vue";
import { ref, computed } from "vue";
import { storeToRefs } from "pinia";
import { IconPackage } from '@/lib/icons';
import FocalImage from "@/components/common/media/FocalImage.vue";
import PortraitOnRequest from "@/components/common/media/PortraitOnRequest.vue";
import BookmarkTab from "@/components/common/entity/BookmarkTab.vue";
import SheetFactLine from "@/components/common/entity/SheetFactLine.vue";
import { useLowArt } from "@/composables/useLowArt";
import RichTextViewer from "@/components/common/richtext/RichTextViewer.vue";
import WeaponMasteryBadge from "@/components/items/WeaponMasteryBadge.vue";
import ItemDocumentSection from "@/components/items/ItemDocumentSection.vue";
import { entryIdOf } from "@/lib/itemRef";
import { hasBases, heldItem } from "@/rules/items/heldItem";
import { formatItemRecharge } from "@/rules/items/itemRules";
import { useItemsByIds } from "@/composables/items/useItemsByIds";
import ItemComesOn from "@/components/items/ItemComesOn.vue";
import { useLootTablesByItem } from "@/composables/dungeon-features/useLootTables";
import CanonHere from "@/components/canon/CanonHere.vue";
import ConnectionsSection from "@/components/connections/ConnectionsSection.vue";
import { isUuid } from "@/lib/library/contentIdentity";
import { useDmCampaigns } from "@/composables/campaign/useCampaigns";
import { useCampaignStore } from "@/stores/campaign";
import { useAuthStore } from "@/stores/auth";
import {
  ITEM_TYPE_LABELS,
  ITEM_RARITY_LABELS,
  RARITY_BG,
  RARITY_LETTERS,
  RARITY_SURFACE_VAR,
  RARITY_TEXT,
} from "@/types/item.types";
import { useSourceTitles } from "@/composables/library/useSourceTitles";
import { armorDemands, armorText } from "@/lib/items/armorText";
import { itemEffectLines, missingArmorNote } from "@/components/items/itemRulesText";
import { placeholderUrl } from "@/lib/placeholderFocalPoints";
import type { Item } from "@/types/item.types";

const props = defineProps<{
  item: Item;
  playerView?: boolean;
  priceOverride?: string | null;
  /** Reading only, in a narrow panel (the Look up tab, #1437): one column, nothing to write, tie or follow. */
  reader?: boolean;
}>();

const pictureWidth = computed(() => (props.reader ? "mx-auto w-40" : "w-full"));

// An entry with bases can be previewed on one of them (#1359). A held item (its id is `entry@base`) is already composed: it shows as
// it is, and everything that is about the entry (canon clues, connections, loot tables) asks for the entry's id.
const previewBaseId = ref<string | null>(null);
const entryId = computed(() => entryIdOf(props.item.id));
const isEntryWithBases = computed(() => hasBases(props.item) && props.item.id === entryId.value);
const { data: baseRows } = useItemsByIds(() => (isEntryWithBases.value ? props.item.bases!.items.map((b) => b.item) : []));
// Written entries belong to the entry, whichever base is previewed or held.
const documentItem = computed(() => (shown.value.id === entryId.value ? shown.value : { ...shown.value, id: entryId.value }));
const shown = computed(() => {
  const base = previewBaseId.value === null ? undefined : baseRows.value.get(previewBaseId.value);
  return isEntryWithBases.value && base !== undefined ? heldItem(props.item, base) : props.item;
});

// Library items name their book by source_document_key; their `source` is only 'srd' or null.
const { labelFor } = useSourceTitles();
const sourceLabel = computed(() =>
  labelFor(shown.value.source_document_key ?? shown.value.source, shown.value.source_title),
);

const effectLines = computed(() => itemEffectLines(shown.value));
const armorNote = computed(() => missingArmorNote(shown.value, !props.playerView));

const containedIn = useLootTablesByItem(entryId);
const { data: allCampaigns } = useDmCampaigns();

const { lowArt } = useLowArt();
const sheetArtTab = ref<'identified' | 'mundane'>('identified');

// ── Written contents + entries ───────────────────────────────────────────────
const { activeCampaignId } = storeToRefs(useCampaignStore());
const auth = useAuthStore();
const canWriteEntries = computed(
  () => !props.playerView || shown.value.content_player_writable,
);
const authorPartyMemberId = computed(
  () => (props.playerView ? auth.linkedPartyMemberId : null),
);

const scopeLabel = computed(() => {
  if (!shown.value.campaign_id) return "General";
  return allCampaigns.value?.find((c) => c.id === shown.value.campaign_id)?.name ?? "Campaign";
});

/** Border tint from the ramp token. `color-mix` rather than an appended hex
 *  alpha, which only worked while these were hex literals (#744). */
const rarityTint = computed(
  () => `color-mix(in oklab, ${RARITY_SURFACE_VAR[shown.value.rarity]} 40%, transparent)`,
);
const displayCost = computed(
  () => props.priceOverride ?? shown.value.cost ?? null,
);

</script>
