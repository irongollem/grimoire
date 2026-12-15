/**
 * Applies a saved key order to a list whose default order is the one given.
 * Saved keys come first, in saved order. Items the order does not mention (a
 * tab added since it was saved) go right after the item that precedes them by
 * default. Saved keys no item has are ignored.
 */
export function applySavedOrder<T>(items: readonly T[], order: readonly string[], keyOf: (item: T) => string): T[] {
  if (order.length === 0) return [...items];
  const saved = new Map(order.map((key, i) => [key, i]));
  const rank = (item: T) => saved.get(keyOf(item)) ?? 0;
  const result = items.filter((item) => saved.has(keyOf(item))).sort((a, b) => rank(a) - rank(b));
  // In default order, so an unlisted predecessor is already placed when needed.
  items.forEach((item, i) => {
    if (saved.has(keyOf(item))) return;
    const at = i > 0 ? result.indexOf(items[i - 1]) : -1;
    result.splice(at + 1, 0, item);
  });
  return result;
}

/**
 * A new order saved over an older one: a key of `previous` that `next` does not
 * mention belongs to an item out of sight right now (rule off, narrow screen),
 * so it goes back right after the key that preceded it.
 */
export function keepUnseenKeys(next: readonly string[], previous: readonly string[]): string[] {
  const result = [...next];
  previous.forEach((key, i) => {
    if (result.includes(key)) return;
    const at = i > 0 ? result.indexOf(previous[i - 1]) : -1;
    result.splice(at + 1, 0, key);
  });
  return result;
}
