import { computed } from "vue";
import type { MaybeRefOrGetter } from "vue";
import { toValue } from "vue";
import { useItemsByIds } from "@/composables/items/useItemsByIds";

/** What an added row is called: the composed name of the reference ("Flame Tongue (Longsword)"), undefined until it is read. */
export function useHeldName(reference: MaybeRefOrGetter<string | null>) {
  const { data } = useItemsByIds(() => [toValue(reference)]);
  return computed(() => {
    const ref = toValue(reference);
    return ref === null ? undefined : data.value.get(ref)?.name;
  });
}
