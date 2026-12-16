import { computed, onScopeDispose, shallowRef, toValue, type MaybeRefOrGetter } from "vue";

/**
 * A page's own title for the phone top bar.
 *
 * The bar names the route (`route.meta.title`), but a page whose title depends
 * on its state (the dashboard is "At the table" or "Prep") has to say so itself:
 * `PageHeader` hides its h1 below md, so the page's own title never reached a
 * phone. Same shape as `useBarCreate`: registration lives for the calling
 * scope, the newest registration that currently offers a title wins (a leaving
 * page's scope can outlast the arriving one's setup), and a getter returning
 * null steps aside without leaving.
 */
interface Entry {
  id: number;
  get: () => string | null;
}

let nextId = 0;
const entries = shallowRef<Entry[]>([]);

/** The title a page registered, or null when none did (the bar then reads the route). */
export const topBarTitle = computed<string | null>(() => {
  for (let i = entries.value.length - 1; i >= 0; i--) {
    const title = entries.value[i].get();
    if (title) return title;
  }
  return null;
});

export function useTopBarTitle(title: MaybeRefOrGetter<string | null>): void {
  const id = ++nextId;
  entries.value = [...entries.value, { id, get: () => toValue(title) }];
  onScopeDispose(() => {
    entries.value = entries.value.filter((e) => e.id !== id);
  });
}
