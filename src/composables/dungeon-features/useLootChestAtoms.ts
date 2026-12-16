import { computed, toValue } from "vue";
import type { MaybeRefOrGetter } from "vue";
import { useItemsByIds } from "@/composables/items/useItemsByIds";
import { knownCoins, type RolledLootEntry } from "@/lib/dungeon-features/lootTableRoll";
import { dropIsIdentified } from "@/lib/items/dropIdentified";
import { hasCoins } from "@/lib/currency/currency";
import { useCurrency } from "@/composables/currency/useCurrency";
import type { LootChestAtom } from "@/types/chat.types";

/**
 * Turn a loot roll into the atoms of a chest. An item atom carries its rarity and
 * whether it is a container, which only the full row knows, so the rolled ids (a
 * handful) are read by id rather than the pool the roll drew from (#972).
 * `isLoading` is true until those rows have arrived: hold a chest back until then,
 * or an item's container flag is written as false.
 */
export function useLootChestAtoms(rolled: MaybeRefOrGetter<readonly RolledLootEntry[]>) {
  const rolledIds = computed(() =>
    toValue(rolled).flatMap((entry) => (entry.type === "item" ? [entry.item_id] : [])),
  );
  const { data: itemsById, isLoading } = useItemsByIds(rolledIds);
  const { currency } = useCurrency();

  const atoms = computed<LootChestAtom[]>(() => {
    const out: LootChestAtom[] = [];
    for (const entry of toValue(rolled)) {
      if (entry.type === "item") {
        const item = itemsById.value.get(entry.item_id);
        for (let i = 0; i < entry.qty; i++) {
          out.push({
            atom_id: crypto.randomUUID(),
            type: "item",
            item_id: entry.item_id,
            // The composed item names it on its base; the roll's own name is the fallback before it is read.
            item_name: item?.name ?? entry.item_name,
            // The chat carries what the table sees: as "Give to…" does, never the true art of a thing nobody has identified.
            item_image_url: dropIsIdentified({ item_rarity: item?.rarity ?? null }) ? (entry.item_image_url ?? null) : (item?.mundane_image_url ?? null),
            item_rarity: item?.rarity ?? null,
            item_is_container: item?.tags.includes("container") ?? false,
          });
        }
      } else if (entry.type === "currency") {
        // A chest may be built from rolls made under another currency; only this
        // campaign's coins can be claimed, and a pool left empty is no atom.
        const coins = knownCoins(entry.coins ?? {}, currency.value);
        if (!hasCoins(coins)) continue;
        out.push({
          atom_id: crypto.randomUUID(),
          type: "currency",
          currency_label: entry.currency_label ?? null,
          coins,
        });
      }
      // "unresolved" entries hit but produced no loot: surfaced separately, never an atom.
    }
    return out;
  });

  return { atoms, isLoading };
}
