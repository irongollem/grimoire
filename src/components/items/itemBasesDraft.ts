import type { Item, ItemIndexEntry, ItemType } from "@/types/item.types";
import type { ItemBase, ItemBases } from "@/types/itemRules.types";

/**
 * The editor's side of an item's `bases` (#1359): which items can come on bases, the quick adds that write the list out, and
 * the small edits of the list. The quick adds read the base rows' own data at the moment of the click and add each base by id;
 * no category is stored, so a base added to the library later is never matched by an old entry.
 */

const BASE_TYPES: readonly ItemType[] = ["weapon", "armor", "shield", "ammunition"];

/** Whether an item of this type can come on bases (what the "Comes on" block is offered for). */
export function canHaveBases(type: ItemType): boolean {
  return BASE_TYPES.includes(type);
}

/** The base rows a type offers: the mundane items of that type, which are never entries with bases of their own. */
export function baseCandidates(index: readonly ItemIndexEntry[], type: ItemType): ItemIndexEntry[] {
  return index.filter((e) => e.is_shared && e.item_type === type && e.rarity === "mundane" && (e.bases === undefined || e.bases === null));
}

export interface QuickAdd {
  key: string;
  label: string;
  types: readonly ItemType[];
  matches: (row: Item) => boolean;
}

const isRanged = (row: Item) => /ranged/i.test(row.subtype ?? "") || (row.weapon_range?.trim() ?? "") !== "" && row.properties.some((p) => /ammunition/i.test(p));
const nameHas = (word: RegExp) => (row: Item) => word.test(row.name);
const armorOf = (category: "light" | "medium" | "heavy") => (row: Item) => row.item_type === "armor" && row.armor?.kind === "body" && row.armor.category === category;

/** A sword is read from the row's name at the click only: the rows say "Martial Melee Weapons" and nothing finer. */
export const QUICK_ADDS: readonly QuickAdd[] = [
  { key: "swords", label: "All swords", types: ["weapon"], matches: (r) => r.item_type === "weapon" && nameHas(/sword|scimitar|rapier|sabre|saber/i)(r) },
  { key: "axes", label: "All axes", types: ["weapon"], matches: (r) => r.item_type === "weapon" && nameHas(/axe\b/i)(r) },
  { key: "melee", label: "All melee", types: ["weapon"], matches: (r) => r.item_type === "weapon" && !isRanged(r) },
  { key: "ranged", label: "All ranged", types: ["weapon"], matches: (r) => r.item_type === "weapon" && isRanged(r) },
  { key: "light", label: "All light armor", types: ["armor"], matches: armorOf("light") },
  { key: "medium", label: "All medium armor", types: ["armor"], matches: armorOf("medium") },
  { key: "heavy", label: "All heavy armor", types: ["armor"], matches: armorOf("heavy") },
  { key: "shields", label: "All shields", types: ["shield"], matches: (r) => r.item_type === "shield" },
];

export function quickAddsFor(type: ItemType): QuickAdd[] {
  return QUICK_ADDS.filter((q) => q.types.includes(type));
}

/** The list with these base rows added, the ones already listed (and their pictures) left as they are. */
export function addBases(current: ItemBases | null, rows: readonly Pick<Item, "id">[]): ItemBases | null {
  const listed = new Set((current?.items ?? []).map((b) => b.item));
  const added: ItemBase[] = rows.filter((r) => !listed.has(r.id)).map((r) => ({ item: r.id }));
  const items = [...(current?.items ?? []), ...added];
  if (items.length === 0) return null;
  return { ...(current?.name === undefined ? {} : { name: current.name }), items };
}

/** The list without a base; an emptied list is no bases at all, so the item is its own thing again. */
export function removeBase(current: ItemBases, id: string): ItemBases | null {
  return addBases({ ...current, items: current.items.filter((b) => b.item !== id) }, []);
}

/** The base's picture and focus set (an empty picture takes both away). */
export function setBasePicture(current: ItemBases, id: string, image_url: string | null, focal_point: { x: number; y: number } | null): ItemBases {
  return {
    ...current,
    items: current.items.map((b) => {
      if (b.item !== id) return b;
      if (image_url === null || image_url === "") return { item: b.item };
      return { item: b.item, image_url, ...(focal_point === null ? {} : { focal_point }) };
    }),
  };
}

/** The pattern set; an empty one is no pattern ("Flame Tongue (Longsword)"). */
export function setBasesName(current: ItemBases, name: string): ItemBases {
  const { name: _old, ...rest } = current;
  return name.trim() === "" ? rest : { ...rest, name: name.trim() };
}

/** What a pattern makes of the first base, for the hint under it. */
export function namePreview(entryName: string, pattern: string | undefined, baseName: string): string {
  return pattern === undefined || pattern === "" ? `${entryName} (${baseName})` : pattern.replaceAll("{base}", baseName);
}
