/*
 * The parts a made place's name is rolled from (`rollPlaceName`). Each name is one pattern with one word from
 * each list. These are our own words; adding or reordering them changes which name a seed rolls, nothing kept.
 */
import type { MadePlaceType } from "@/mapwright/lib/place/madePlace";

export interface NameParts {
  /** `{a}` and `{b}` take a word from the list of the same name. */
  pattern: string;
  a: readonly string[];
  b: readonly string[];
}

const words = (list: string) => list.split(" ");

export const PLACE_NAME_PARTS: Record<MadePlaceType, NameParts> = {
  tavern: {
    pattern: "The {a} {b}",
    a: words("Gilded Drowsy Crooked Laughing Salted Copper Red Blind Merry Weeping Dancing Rusty Silver Muddy Lucky Old Thirsty Brazen Sleeping Black"),
    b: words("Eel Goose Boar Lantern Kettle Stag Badger Pike Barrel Raven Anchor Hare Ox Tankard Otter Magpie Bell Plough Ferret Crown"),
  },
  inn: {
    pattern: "The {a} {b}",
    a: words("Wayfarer's Pilgrim's Drover's Ferryman's Shepherd's Tinker's Miller's Carter's Falconer's Weaver's Fisher's Hunter's Beggar's Bishop's Widow's Sailor's Mason's Pedlar's"),
    b: words("Rest Lodge Arms Hearth Pillow Haven Respite Gate Lamp Bed Roost Nook Table Bough Welcome Door Stirrup Cup"),
  },
  store: {
    pattern: "{a}'s {b}",
    a: words("Alder Bramble Corwin Dunmore Elsby Fennick Garrow Hobb Ivy Jessop Kettering Lowell Marrow Nettle Orrin Pettigrew Quill Rook Sable Thorne"),
    b: [
      "Sundries", "Provisions", "Dry Goods", "Chandlery", "Supplies", "Oddments", "Wares", "Exchange", "Emporium",
      "Stores", "Mercantile", "Trading Post", "Notions", "Curios", "Larder", "Counter",
    ],
  },
  building: {
    pattern: "{a} {b}",
    a: words("Ashen Bellwether Cinder Dovecote Elder Foxglove Gable Harrow Ivory Juniper Kestrel Linden Mossgrown Nightjar Oaken Primrose Quarry Rushlight Slate Tallow Umber Willow"),
    b: words("House Hall Lodge Court Cottage Yard Manor Rooms Loft Croft Chambers Steps Gatehouse Barn Row Place"),
  },
  dungeon: {
    pattern: "The {a} {b}",
    a: words("Sunken Forgotten Hollow Drowned Shattered Silent Gnawing Blackened Buried Whispering Sealed Starless Bleeding Frozen Nameless Rotting Howling Ashen Chained Broken"),
    b: words("Vault Crypt Warren Undercroft Pit Catacomb Cistern Barrow Gaol Sepulchre Tunnels Deeps Ossuary Cellars Maw Sanctum Shaft Labyrinth"),
  },
  wilds: {
    pattern: "{a} {b}",
    a: words("Adder's Crow's Wolfsbane Heron Bracken Mirefen Thistle Greywether Hagstone Lark's Bittern Gorse Sedge Yew Vixen's Windlass Cuckoo Hoarfrost Burdock Curlew"),
    b: words("Hollow Copse Fen Thicket Meadow Ridge Dell Mire Spinney Heath Glade Tor Marsh Common Wood Bottom Scar"),
  },
};
