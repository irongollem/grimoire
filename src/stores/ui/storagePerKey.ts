import { effectScope, type Ref } from "vue";
import { useStorage } from "@vueuse/core";
import { safeLocalStorage } from "@/lib/safeLocalStorage";

/**
 * One persisted ref per key, cached so every asker shares one value. Each ref lives in its own detached scope:
 * made in the first asker's scope it would stop writing to storage as soon as that component unmounted.
 */
export function storagePerKey<T extends string | number | boolean | object>(prefix: string, initial: () => T) {
  const scope = effectScope(true);
  const refs = new Map<string, Ref<T>>();
  return (key: string): Ref<T> => {
    let value = refs.get(key);
    if (!value) {
      value = scope.run(() => useStorage(`${prefix}:${key}`, initial(), safeLocalStorage())) as Ref<T>;
      refs.set(key, value);
    }
    return value;
  };
}
