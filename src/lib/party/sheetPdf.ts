/**
 * Character sheet pages → one PDF, a page image per `.cs-page`.
 *
 * Each page is drawn by modern-screenshot, which serialises the page into an
 * SVG `foreignObject` so the browser paints it exactly as on screen, and is
 * placed full-bleed on a PDF page by pdf-lib. Both libraries were already in
 * the app (Card Forge's card image, the Scriptorium's PDFs); until 2 Dec 2026
 * this ran on html2canvas + jsPDF, two packages used nowhere else, one of them
 * unmaintained since 2022 and together the only thing pulling core-js and
 * canvg into the build.
 *
 * The page is a JPEG at quality 0.92, scale 2, as before. The illustrated
 * plates' header in IllustratedSheet.vue explains why that re-encode, not the
 * plate format, is the fidelity ceiling.
 *
 * Loaded only through the dynamic import in `useCharacterSheetPdf`, so neither
 * library reaches the sheet screen until someone exports.
 */
import { PDFDocument } from "pdf-lib";
import { createContext, destroyContext, domToJpeg } from "modern-screenshot";
import { applyClamps, measureClamps } from "@/lib/cardforge/lineClamp";
import type { SheetPageSize } from "@/components/character-sheet/illustrated/sheetTypes";

/** PDF user-space units are points, 1/72 inch. */
const POINTS_PER_INCH = 72;
const MM_PER_INCH = 25.4;

/**
 * The printed page in points. A4 is ISO 216, 210 × 297 mm; Letter is ANSI A,
 * 8.5 × 11 in. (Letter was given as 216 × 279 mm before, which rounded it to
 * 612.3 × 790.9 pt, a page 1 pt short of what a Letter printer feeds.)
 */
export const PAGE_POINTS: Record<SheetPageSize, { w: number; h: number }> = {
  A4: { w: (210 / MM_PER_INCH) * POINTS_PER_INCH, h: (297 / MM_PER_INCH) * POINTS_PER_INCH },
  Letter: { w: 8.5 * POINTS_PER_INCH, h: 11 * POINTS_PER_INCH },
};

/** Rasterisation scale: 2 device pixels per CSS pixel, about 192 dpi on paper. */
const SCALE = 2;
const JPEG_QUALITY = 0.92;

/**
 * Draws each page at `px` CSS pixels and returns the PDF's bytes, one PDF page
 * per element, in order, each filling a `pageSize` page edge to edge.
 */
export async function sheetPagesToPdf(
  pages: readonly HTMLElement[],
  pageSize: SheetPageSize,
  px: { w: number; h: number },
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const { w: ptW, h: ptH } = PAGE_POINTS[pageSize];

  for (const page of pages) {
    // A clamped field loses its "…" inside a foreignObject, so the cut text is
    // written into the drawn copy instead (lineClamp.ts, the same fix Card
    // Forge's card image needed). The illustrated sheet clamps its prose boxes.
    const clamps = measureClamps(page);
    try {
      const context = await createContext(page, {
        width: px.w,
        height: px.h,
        scale: SCALE,
        // Set here, not left to `domToJpeg`: handed a prepared context, it
        // keeps the context's type, which defaults to PNG, and pdf-lib's
        // `embedJpg` then refuses the page ("SOI not found in JPEG").
        type: "image/jpeg",
        quality: JPEG_QUALITY,
        backgroundColor: "#ffffff",
        onCloneNode: (clone) => applyClamps(clone, clamps.keep),
      });
      try {
        const jpeg = await pdf.embedJpg(await domToJpeg(context));
        pdf.addPage([ptW, ptH]).drawImage(jpeg, { x: 0, y: 0, width: ptW, height: ptH });
      } finally {
        destroyContext(context);
      }
    } finally {
      clamps.untag();
    }
  }

  return pdf.save();
}
