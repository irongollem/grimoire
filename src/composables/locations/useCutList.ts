import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useLocationsUiStore } from "@/stores/ui/locations";

/** How many rows a drawer of the details card shows before "Show all" (design 13, frame 03). */
export const CUT_AT = 5;

/**
 * A long list in a drawer, filtered in place and cut short. The filter runs over
 * the whole list and the cut over what matched, so a match far down is never hidden.
 * Both live in the UI store under `key`, until the card turns to another place.
 */
export function useCutList<T>(
  items: MaybeRefOrGetter<readonly T[]>,
  key: MaybeRefOrGetter<string>,
  match: (item: T, needle: string) => boolean,
) {
  const ui = useLocationsUiStore();

  const filter = computed({
    get: () => {
      const { [toValue(key)]: text = "" } = ui.placeDrawerFilter;
      return text;
    },
    set: (text: string) => {
      ui.placeDrawerFilter = { ...ui.placeDrawerFilter, [toValue(key)]: text };
    },
  });
  const showAll = computed({
    get: () => ui.placeDrawerShowAll.includes(toValue(key)),
    set: (all: boolean) => {
      const others = ui.placeDrawerShowAll.filter((k) => k !== toValue(key));
      ui.placeDrawerShowAll = all ? [...others, toValue(key)] : others;
    },
  });

  const matches = computed(() => {
    const needle = filter.value.trim().toLowerCase();
    return needle ? toValue(items).filter((item) => match(item, needle)) : toValue(items);
  });
  const shown = computed(() => (showAll.value ? matches.value : matches.value.slice(0, CUT_AT)));
  const total = computed(() => toValue(items).length);
  const matchCount = computed(() => matches.value.length);

  return { shown, total, matchCount, filter, showAll };
}
