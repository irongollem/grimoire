// The items the Grimoire Tables shop drafts link (#1449 round 4b): a `[[Name]]` or `[[Name|shown text]]` mark in a shop kind's
// entry names a real library item the shop stocks, and the entry's `stock` lists their `conceptual_key`s in draft order. The
// name is the key (case does not matter); the value is `library_items.conceptual_key`, which every edition and book that holds
// the item shares, so the card picks the visible row of the campaign's own books at runtime (`placeRoll.ts`). Never matched by
// name at runtime: the mark in the draft is the data. An item the library lacks is not here, and a mark for one is an error.
// `supabase/checks/content_integrity.sql` fails a deploy whose `stock` key the library does not hold.

/** Library name (lower case) -> `library_items.conceptual_key`. Mundane gear: the Grimoire Equipment book, else the SRD. */
export const ITEM_LINKS = new Map([
  ["arrows (20)", "arrows_20"],
  ["beeswax (block)", "beeswax_block"],
  ["bell", "bell"],
  ["book", "book"],
  ["bridle and bit", "bridle_and_bit"],
  ["candle", "candle"],
  ["cartographer's tools", "cartographer_s_tools"],
  ["chain (10 feet)", "chain_10_feet"],
  ["dagger", "dagger"],
  ["feathers (bundle)", "feathers_bundle"],
  ["hammer", "hammer"],
  ["healing salve (pot)", "healing_salve_pot"],
  ["herbal tea (cup)", "herbal_tea_cup"],
  ["ink (1 ounce bottle)", "ink_1_ounce_bottle"],
  ["ink pen", "ink_pen"],
  ["journal", "journal"],
  ["local area map", "local_area_map"],
  ["oil (flask)", "oil_flask"],
  ["padlock", "padlock"],
  ["parchment (one sheet)", "parchment_one_sheet"],
  ["poultice", "poultice"],
  ["quiver", "quiver"],
  ["riding saddle", "riding_saddle"],
  ["rope, hempen (50 feet)", "rope_hempen_50_feet"],
  ["saddlebag", "saddlebag"],
  ["scabbard", "scabbard"],
  ["sealing wax", "sealing_wax"],
  ["shortsword", "shortsword"],
  ["signet ring", "signet_ring"],
  ["soap", "soap"],
  ["tanned leather", "tanned_leather"],
  ["thieves' tools", "thieves_tools"],
  ["vial", "vial"],
  ["whetstone", "whetstone"],
]);

/**
 * The `conceptual_key`s whose library row is chosen together with a base (a "+1 weapon" on a sword): a shop cannot stock one
 * without the DM picking the base, so a mark for one is an error. Read from `library_items.bases` when this was written.
 */
export const ITEMS_WITH_BASES = new Set([
  "adamantine_armor", "armor_1", "armor_2", "armor_3", "armor_of_resistance", "armor_of_vulnerability", "armor_of_warding_1",
  "armor_of_warding_2", "armor_of_warding_3", "berserker_axe", "dancing_sword", "dawn_shard", "defender", "demon_armor",
  "dragon_slayer", "dwarven_plate", "elven_chain", "flame_tongue", "frost_brand", "giant_slayer", "hammer_of_thunderbolts",
  "holy_avenger", "iceblink_sword", "luck_blade", "mithral_armor", "nine_lives_stealer", "oathbow", "plate_armor_of_etherealness",
  "slimeblade", "standard_of_divinity", "sword_of_life_stealing", "sword_of_sharpness", "sword_of_wounding", "vicious_weapon",
  "vorpal_sword", "weapon_1", "weapon_2", "weapon_3", "weapon_of_warning", "white_ape_armor",
]);

/** The `conceptual_key` of an item by its name, or `undefined`. */
export function itemKey(name) {
  return ITEM_LINKS.get(name.trim().toLowerCase());
}
