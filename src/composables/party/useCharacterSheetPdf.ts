import { ref, createApp, nextTick, type Component } from "vue";
import type { PartyMember } from "@/types/party.types";
import type { PartyInventoryItem } from "@/types/inventory.types";
import type { Item } from "@/types/item.types";
import type { SheetClassInput } from "@/rules/sheetClassData";
import type { JackOfAllTrades } from "@/rules/skillCheck";
import type { SheetNumbers } from "@/rules/sheetNumbers";
import CharacterSheetRenderer from "@/components/character-sheet/CharacterSheetRenderer.vue";
import IllustratedSheetDocument from "@/components/character-sheet/illustrated/IllustratedSheetDocument.vue";
import { PAGE_PX as ILLUSTRATED_PAGE_PX, type IllustratedTheme, type SheetPageSize, type SheetTheme } from "@/components/character-sheet/illustrated/sheetTypes";
import { fetchBackstoryOpening } from "@/lib/party/backstoryOpening";
import { chunksArrived } from "@/lib/staleChunkRecovery";
import { downloadBlob } from "@/lib/downloadBlob";

/** Two distinct export styles: the CSS-themed "clean" sheets, and the fully
 *  illustrated baked-plate sheets (front + back). */
export type SheetMode = "clean" | "illustrated";

export const SHEET_THEMES: { id: SheetTheme; label: string }[] = [
  { id: "default",   label: "Default" },
  { id: "horror",    label: "Horror" },
  { id: "fairy",     label: "Fairy & Whimsey" },
  { id: "adventure", label: "Adventure" },
  { id: "sumie",     label: "Sumi-e" },
];

export type { IllustratedTheme };

/** Themes for the illustrated mode — one baked plate set per id. */
export const ILLUSTRATED_THEMES: { id: IllustratedTheme; label: string }[] = [
  { id: "classic",   label: "Classic" },
  { id: "adventure", label: "Adventure" },
  { id: "gothic",    label: "Gothic" },
  { id: "fairy",     label: "Fairy" },
  { id: "sumie",     label: "Sumi-e" },
];

export interface SheetExportOptions {
  pageSize?: SheetPageSize;
  mode?: SheetMode;
  /** Clean-mode CSS theme. */
  theme?: SheetTheme;
  /** Illustrated-mode plate theme. */
  illustratedTheme?: IllustratedTheme;
  speciesName?: string | null;
  sensesText?: string | null;
  backgroundName?: string | null;
  /** The calculated Armour Class, from `useArmorClass().acFor`. */
  ac: number;
  /** The speed and hit point maximum the sheet states, from `useSheetNumbers`. */
  numbers: SheetNumbers;
  /** Jack of All Trades, from `useJackOfAllTrades` (the off-screen app has no query client). */
  jack: JackOfAllTrades;
  /** Vault items backing equipped weapons — illustrated mode's attack math. */
  items?: Item[];
}

// Clean-mode pixel dims — must match the `.cs-page` sizing in character-sheet/base.css.
// Illustrated mode uses its own PAGE_PX (imported above) so the two modes can never
// drift out of sync with each other.
const PAGE_DIMS_PX: Record<SheetPageSize, { w: number; h: number }> = {
  A4:     { w: 794, h: 1123 },
  Letter: { w: 816, h: 1056 },
};

export function useCharacterSheetPdf() {
  const isGenerating = ref(false);

  async function exportPdf(
    member: PartyMember,
    inventory: PartyInventoryItem[],
    classInput: SheetClassInput,
    {
      pageSize = "A4",
      mode = "clean",
      theme = "default",
      illustratedTheme = "classic",
      speciesName = null,
      sensesText = null,
      backgroundName = null,
      ac,
      numbers,
      jack,
      items = [],
    }: SheetExportOptions,
  ): Promise<void> {
    isGenerating.value = true;

    // The off-screen app has no query client, so the private opening is read here. A reader who may not see it gets null.
    let backstoryOpening: string | null = null;
    if (mode === "illustrated") {
      try {
        backstoryOpening = await fetchBackstoryOpening(member.id);
      } catch (error) {
        isGenerating.value = false;
        throw error;
      }
    }

    const { w: pxW, h: pxH } = mode === "illustrated" ? ILLUSTRATED_PAGE_PX[pageSize] : PAGE_DIMS_PX[pageSize];

    // Create an off-screen container at exact page dimensions
    const container = document.createElement("div");
    container.style.cssText =
      `position:fixed;top:-9999px;left:-9999px;width:${pxW}px;overflow:hidden;z-index:-1;`;
    document.body.appendChild(container);

    // Both renderers emit one `.cs-page` element per printed page, so the capture
    // loop below is identical regardless of mode. Each takes its own `theme`
    // vocabulary, so resolve the right component + theme prop up front.
    const root: Component = mode === "illustrated" ? IllustratedSheetDocument : CharacterSheetRenderer;
    const app = createApp(root, {
      member,
      inventory,
      classInput,
      pageSize,
      theme: mode === "illustrated" ? illustratedTheme : theme,
      speciesName,
      backgroundName,
      ac,
      numbers,
      jack,
      ...(mode === "illustrated" ? { items, backstoryOpening } : { sensesText }),
    });
    app.mount(container);

    try {
      // The PDF code (pdf-lib + modern-screenshot) is only ever needed once a
      // user actually exports a sheet. Keep the lazy import inside this cleanup
      // guard so a failed chunk request cannot leave the export permanently busy.
      const modules = [await import("@/lib/party/sheetPdf")] as const;
      // A stale chunk resolves to `undefined` rather than rejecting — see
      // chunksArrived's docstring. Bail out quietly: no PDF is produced, but
      // the `finally` below still unmounts the off-screen render and clears
      // `isGenerating`, so the UI settles back to "Export PDF" rather than
      // claiming an export that never happened.
      if (!chunksArrived(modules)) return;
      const [{ sheetPagesToPdf }] = modules;

      await nextTick();
      await document.fonts.ready;

      const pages = Array.from(container.querySelectorAll<HTMLElement>(".cs-page"));
      const bytes = await sheetPagesToPdf(pages, pageSize, { w: pxW, h: pxH });

      const filename = `${member.name.replace(/\s+/g, "_")}_character_sheet.pdf`;
      downloadBlob(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" }), filename);
    } finally {
      app.unmount();
      document.body.removeChild(container);
      isGenerating.value = false;
    }
  }

  return { isGenerating, exportPdf };
}
