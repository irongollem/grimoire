// The creatures the Grimoire Tables drafts link (#1449): a `[[Name]]` or `[[Name|shown text]]` mark in an entry becomes the
// entry's `ref` ({ kind: "monster", id }), so a rolled entry shows that creature's picture and opens its stat block. The
// name is the key (case does not matter); the id is a `library_monsters` row. A creature the library lacks is not here,
// and a mark for one is an error, never a guess. The 2024 SRD row where there is one, then the 2014 SRD, then another book.
// `supabase/checks/content_integrity.sql` fails a deploy whose entry names a monster the library does not hold.

/** Library name (lower case) -> `library_monsters.id`. */
export const CREATURE_LINKS = new Map([
  ["brown bear", "srd_srd_2024_brown_bear"],
  ["deer", "srd_srd_2024_deer"],
  ["giant boar", "srd_srd_2024_giant_boar"],
  ["giant crab", "srd_srd_2024_giant_crab"],
  ["giant crocodile", "srd_srd_2024_giant_crocodile"],
  ["giant frog", "srd_srd_2024_giant_frog"],
  ["giant scorpion", "srd_srd_2024_giant_scorpion"],
  ["giant spider", "srd_srd_2024_giant_spider"],
  ["giant wasp", "srd_srd_2024_giant_wasp"],
  ["goat", "srd_srd_2024_goat"],
  ["green hag", "srd_srd_2024_green_hag"],
  ["hill giant", "srd_srd_2024_hill_giant"],
  ["jackal", "srd_srd_2024_jackal"],
  // The 2024 SRD has no lizardfolk: the 2014 SRD's.
  ["lizardfolk", "srd_srd_lizardfolk"],
  ["mammoth", "srd_srd_2024_mammoth"],
  ["polar bear", "srd_srd_2024_polar_bear"],
  ["scorpion", "srd_srd_2024_scorpion"],
  ["stirge", "srd_srd_2024_stirge"],
  ["will-o'-wisp", "srd_srd_2024_will_o_wisp"],
  ["winter wolf", "srd_srd_2024_winter_wolf"],
  ["wolf", "srd_srd_2024_wolf"],
  // Not an SRD creature: the only Yeti in the library is the Level Up (A5E) one. The maintainer decides whether it stays.
  ["yeti", "srd_yeti_a5e"],
]);

/** The library id of a creature by its name, or `undefined`. */
export function creatureId(name) {
  return CREATURE_LINKS.get(name.trim().toLowerCase());
}
