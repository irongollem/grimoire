<!--
  IllustratedSheetDocument.vue — the full two-page illustrated character sheet:
  front (stats/combat) then back (roleplay/story). Each side is one IllustratedSheet
  whose root carries `.cs-page`, so the existing html2canvas → jsPDF loop in
  useCharacterSheetPdf captures both pages with no changes. Also used directly as
  the live export preview.
-->
<template>
  <div class="illustrated-doc">
    <IllustratedSheet
      :member="member"
      :inventory="inventory"
      :class-input="classInput"
      side="front"
      :theme="theme"
      :page-size="pageSize"
      :species-name="speciesName"
      :background-name="backgroundName"
      :ac="ac"
      :speed="speed"
      :jack="jack"
      :items="items"
      :debug="debug"
    />
    <IllustratedSheet
      :member="member"
      :inventory="inventory"
      :class-input="classInput"
      side="back"
      :backstory-opening="backstoryOpening"
      :theme="theme"
      :page-size="pageSize"
      :species-name="speciesName"
      :background-name="backgroundName"
      :ac="ac"
      :speed="speed"
      :jack="jack"
      :debug="debug"
    />
  </div>
</template>

<script setup lang="ts">
import type { PartyMember } from "@/types/party.types";
import type { PartyInventoryItem } from "@/types/inventory.types";
import type { Item } from "@/types/item.types";
import type { JackOfAllTrades } from "@/rules/skillCheck";
import type { SpeedLine } from "@/rules/fight/creatureSpeed";
import type { SheetClassInput } from "@/rules/sheetClassData";
import IllustratedSheet from "./IllustratedSheet.vue";
import type { IllustratedTheme, SheetPageSize } from "./sheetTypes";

defineProps<{
  member: PartyMember;
  inventory: PartyInventoryItem[];
  classInput: SheetClassInput;
  theme: IllustratedTheme;
  pageSize: SheetPageSize;
  speciesName?: string | null;
  backgroundName?: string | null;
  /** The calculated Armour Class, from `useArmorClass().acFor`. */
  ac: number;
  /** The speed the sheet states (`useSheetSpeed`). */
  speed: SpeedLine;
  /** Jack of All Trades, scored on the front. */
  jack: JackOfAllTrades;
  /** Vault items backing equipped weapons (real attack math on the front). */
  items?: Item[];
  /** Calibration aid: outline each overlay box (preview only). */
  debug?: boolean;
  /** The private backstory opening, printed on the back. Null prints the blank box. */
  backstoryOpening?: string | null;
}>();
</script>

<style>
.illustrated-doc { display: flex; flex-direction: column; gap: 24px; }
</style>
