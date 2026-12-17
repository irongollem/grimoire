/*
 * Grimoire's own word lists for town names (#1456). A stored recipe draws its names from these by position, so
 * adding, removing or reordering an entry renames places on existing maps.
 */

export const TOWN_FIRST = [
  "Alder", "Amber", "Barrow", "Birch", "Bramble", "Copper", "Crow", "Deep", "East", "Fallow", "Flint", "Fox",
  "Gold", "Hazel", "Heron", "High", "Iron", "Kings", "Lark", "Long", "Moss", "Otter", "Raven", "Red", "Reed",
  "Sallow", "Silver", "Sorrel", "Swan", "White", "Willow", "Winter",
] as const;

export const TOWN_LAST = [
  "bank", "brook", "cliff", "cote", "cross", "dale", "fall", "field", "gate", "haven", "hollow", "hurst", "lea",
  "marsh", "moor", "reach", "rise", "shaw", "stow", "strand", "vale", "wade", "water", "wold",
] as const;

export const RIVERS = [
  "Alva", "Arle", "Bryn", "Cade", "Derrow", "Elver", "Ilder", "Isen", "Kettle", "Linnet", "Marl", "Nadder",
  "Orrin", "Quill", "Rill", "Senna", "Teme", "Ulla", "Vell", "Wissey",
] as const;

/** Drawn once per unnamed street. */
export const TRADES = [
  "Apothecary", "Baker", "Basket", "Bell", "Brewer", "Brick", "Cheese", "Cloth", "Cobbler", "Currier", "Dyer",
  "Farrier", "Fletcher", "Fuller", "Glover", "Goose", "Honey", "Horner", "Linen", "Malt", "Mason", "Mercer",
  "Needle", "Oil", "Parchment", "Pewter", "Potter", "Saddler", "Sailmaker", "Spice", "Tallow", "Thatcher",
  "Vintner", "Wheelwright",
] as const;

export const DEDICATIONS = [
  "the Dawn", "the Lantern", "the Harvest", "the Tides", "the Hearth", "the Seven Stars", "the Quiet Mother",
  "the Wayfarer", "the Open Hand", "the Silver Moon", "the First Flame", "the Deep Well",
] as const;

export const GUILDS = [
  "Weavers'", "Masons'", "Mercers'", "Vintners'", "Smiths'", "Dyers'", "Coopers'", "Tanners'", "Shipwrights'",
  "Goldsmiths'", "Bakers'", "Carpenters'",
] as const;

/** The belts between wall rings, by the number of the ring that closes them, from ring 1 out. */
export const BELT_NAMES = ["Inner City", "Outer City", "New City", "Far City"] as const;

/** A district's name by the kind of ward. */
export const WARD_NAMES = {
  temple: ["Temple Ward", "Minster Ward", "The Precinct", "Bellside"],
  castle: ["Castle Ward", "Under the Keep", "The Bailey", "Watch Hill"],
  docks: ["Dockside", "The Wharves", "Mooring Ward", "Saltside"],
  crafts: ["Crafts Quarter", "Guild Ward", "The Workyards", "Kiln Ward", "Hammer Ward"],
  slums: ["The Warrens", "Mudside", "The Tangle", "Ragfield", "Sinkwell"],
  suburb: ["Newfields", "Outer Green", "Cattle Side", "The Orchards", "Gatefoot", "Westering"],
} as const;
