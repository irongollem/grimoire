/**
 * The arithmetic behind `VirtualGrid`, kept free of the DOM so it can be tested
 * without layout (jsdom has none). A virtualized grid has to know what CSS
 * would have decided on its own: how many columns a row holds, and which items
 * land in which row.
 */
/**
 * What `grid-template-columns: repeat(auto-fill, minmax(min, 1fr))` resolves to
 * for a container `widthPx` wide: as many `minPx` tracks as fit with a gap
 * between each pair. Never fewer than one, as in CSS, where a track wider than
 * the container still gets drawn.
 */
export function autoFillColumns(widthPx: number, minPx: number, gapPx: number): number {
  if (!(widthPx > 0) || !(minPx > 0)) return 1;
  return Math.max(1, Math.floor((widthPx + gapPx) / (minPx + gapPx)));
}

/**
 * The narrowest a `VirtualGrid` card may be drawn (rem). Its `columns` follow the
 * window, but a docked side panel takes the list's room without changing the
 * window, and four cards of 99px hold neither a name nor the chips over the
 * picture. 8rem fits the widest of those chips.
 */
export const MIN_CARD_REM = 8;

/**
 * `columns`, or fewer where a list `widthPx` wide cannot hold that many cards of
 * `MIN_CARD_REM`. Before the list is measured (`widthPx` 0) it is `columns`.
 */
export function fittingColumns(columns: number, widthPx: number, remPx: number, gapPx: number): number {
  if (!(widthPx > 0)) return columns;
  return Math.min(columns, autoFillColumns(widthPx, MIN_CARD_REM * remPx, gapPx));
}

/** Number of rows needed to hold `itemCount` items, `columns` to a row. */
export function rowCount(itemCount: number, columns: number): number {
  if (itemCount <= 0) return 0;
  return Math.ceil(itemCount / Math.max(1, columns));
}

/** The items of row `rowIndex` (the last row may be short). */
export function rowItems<T>(items: readonly T[], columns: number, rowIndex: number): T[] {
  const cols = Math.max(1, columns);
  return items.slice(rowIndex * cols, rowIndex * cols + cols);
}

/** Index of the row an item sits in, e.g. to scroll an item into view. */
export function rowOfItem(itemIndex: number, columns: number): number {
  return Math.floor(itemIndex / Math.max(1, columns));
}
