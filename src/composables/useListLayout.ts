import { computed, effectScope, toValue, type MaybeRefOrGetter, type WritableComputedRef } from "vue";
import { useStorage } from "@vueuse/core";
import { safeLocalStorage } from "@/lib/safeLocalStorage";
import { useLowArt } from "@/composables/useLowArt";

/**
 * How a list shows its items: one per row, or as a grid of cards. Every catalogue
 * list offers both, so the choice is the same word everywhere. (`ListSkeleton`'s
 * `gallery` variant is a skeleton shape, not a layout value.)
 */
export type ListLayout = "rows" | "grid";

/**
 * A situation with its own choice for a list (a running session, a phone):
 * stored apart from the everyday one, under `"<listKey>@<key>"`, and `default`
 * until the viewer picks there.
 */
export interface ListLayoutContext {
  key: string;
  default: ListLayout;
}

const isListLayout = (value: unknown): value is ListLayout =>
  value === "rows" || value === "grid";

// One storage key for every list, holding `{ [listKey]: layout }`. A single
// shared ref (made on first use, so nothing touches storage at import) means
// the page header's toggle and the list body, which both call `useListLayout`
// with the same key, always see the same value.
//
// It is made in a detached effect scope, not in the calling component's: the
// ref outlives the first page that asked for it, and `useStorage`'s
// write-through watcher belongs to whichever scope creates it. Made inside
// /npcs, it stopped writing the moment the DM left for /monsters, so every
// choice after that lived in memory only and was gone on reload.
let layouts: ReturnType<typeof useStorage<Record<string, ListLayout>>> | null = null;

function store() {
  if (!layouts) {
    const created = effectScope(true).run(() =>
      useStorage<Record<string, ListLayout>>("grimoire:list-layouts", {}, safeLocalStorage()),
    );
    if (!created) throw new Error("useListLayout: the detached scope did not run");
    layouts = created;
  }
  return layouts;
}

/**
 * The lists that opted into low art (they pass `ledger` to their EntityCollection,
 * or to DungeonCraftEntityGrid). Keep this equal to them: a list that never drew
 * a ledger has no rows layout built for text, and its cards are its pictures, so
 * low art must not flip it to rows.
 */
export const LOW_ART_LISTS: ReadonlySet<string> = new Set([
  "npcs",
  "monsters",
  "spells",
  "items",
  "deities",
  "factions",
  "pantheons",
  "hall-of-heroes",
  "codex-species",
  "codex-backgrounds",
  "codex-classes",
  "codex-archetypes",
  "recipes",
  "traps",
  "puzzles",
  "dungeon-features",
  "notice-boards",
]);

/**
 * The persisted layout of one list, as a writable ref. `listKey` names the list
 * ("npcs", "monsters"); `defaultLayout` is what a first visit gets, and what an
 * unrecognised stored value falls back to. Call it with the same key from the
 * page header (for `<ListLayoutToggle v-model>`) and from the list body.
 *
 * With low art on, a low-art list nobody has chosen for opens on rows: a list with no
 * pictures reads best down a column. A stored choice always wins.
 *
 * `context` (a value, ref or getter; it may change while mounted) swaps both the
 * stored choice and the default for the context's own, low art or not. While it
 * is undefined the list behaves as without it. The toggle and the list body must
 * pass the same context.
 */
export function useListLayout(
  listKey: string,
  defaultLayout: ListLayout,
  context?: MaybeRefOrGetter<ListLayoutContext | undefined>,
): WritableComputedRef<ListLayout> {
  const all = store();
  const { lowArt } = useLowArt();
  const storedKey = (ctx: ListLayoutContext | undefined) => (ctx ? `${listKey}@${ctx.key}` : listKey);
  return computed({
    get: () => {
      const ctx = toValue(context);
      const stored: unknown = all.value[storedKey(ctx)];
      if (isListLayout(stored)) return stored;
      if (ctx) return ctx.default;
      return lowArt.value && LOW_ART_LISTS.has(listKey) ? "rows" : defaultLayout;
    },
    set: (value) => {
      all.value = { ...all.value, [storedKey(toValue(context))]: value };
    },
  });
}
