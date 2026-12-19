/*
 * A binary min-heap, for the searches that take the cheapest open item next (#1456). `before` must be a total
 * order: with ties left open, the pop order would depend on the order of the pushes.
 */
export class Heap<T> {
  private readonly items: T[] = [];
  private readonly before: (a: T, b: T) => boolean;

  constructor(before: (a: T, b: T) => boolean) {
    this.before = before;
  }

  get size(): number {
    return this.items.length;
  }

  push(item: T): void {
    const { items, before } = this;
    let i = items.length;
    while (i > 0) {
      const up = Math.floor((i - 1) / 2);
      if (!before(item, items[up])) break;
      items[i] = items[up];
      i = up;
    }
    items[i] = item;
  }

  /** Removes and returns the first item, or undefined when empty. */
  pop(): T | undefined {
    const { items, before } = this;
    if (items.length <= 1) return items.pop();
    const top = items[0];
    const last = items[items.length - 1];
    items.length--;
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= items.length) break;
      if (child + 1 < items.length && before(items[child + 1], items[child])) child++;
      if (!before(items[child], last)) break;
      items[i] = items[child];
      i = child;
    }
    items[i] = last;
    return top;
  }
}
