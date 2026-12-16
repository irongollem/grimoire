/**
 * The shelf's analog Make rows beside Names (#1449, design frame 01): NPC, Tavern, Shop, Hoard, Rumour, Trinket, Weather and
 * the Wilderness encounter, in the design's order. None asks a model, so they are offered at every stop of the AI slider
 * and carry no AI mark. NPC, Tavern, Shop, Hoard and Wilderness encounter open their own card (Roll is its free route; the
 * AI-only fields are the card's to hide; the last four have no gilt button at all); Rumour and Trinket open straight on a
 * rolled card; Weather opens the weather card, which reads the calendar. Hoard and the encounter are 5e (their generators
 * are `fiveE`), so a system without stat blocks does not see them.
 */
import { IconCoins, IconCompassRose, IconGem, IconMessage, IconNavHearth, IconNavItemVault, IconNavNpcs, IconWeather } from "@/lib/icons";
import type { ShelfRow, ShelfSource } from "@/lib/familiarShelf/shelf";

/** The generators these rows open, so the AI catalogue's own rows (`generatorRows`) leave them out. */
export const ANALOG_GENERATORS: readonly string[] = ["npc", "tavern", "shop", "hoard", "wilderness"];

export const analogRows: ShelfSource = ({ offers, openGenerator, openRoller, openWeather }) => {
  const stats = offers("stat-blocks");
  const rows: (ShelfRow | null)[] = [
    { id: "npc", group: "make", label: "NPC", hint: "a person, rolled from tables", ai: false, icon: IconNavNpcs, open: () => openGenerator("npc") },
    { id: "tavern", group: "make", label: "Tavern", hint: "a name, a look, what it is known for", ai: false, icon: IconNavHearth, open: () => openGenerator("tavern") },
    { id: "shop", group: "make", label: "Shop", hint: "what it sells and its quirk", ai: false, icon: IconCoins, open: () => openGenerator("shop") },
    stats ? { id: "hoard", group: "make", label: "Hoard", hint: "treasure for a tier of play", ai: false, icon: IconNavItemVault, open: () => openGenerator("hoard") } : null,
    { id: "rumour", group: "make", label: "Rumour", hint: "something people say", ai: false, icon: IconMessage, open: () => openRoller("rumour") },
    { id: "trinket", group: "make", label: "Trinket", hint: "a small thing from a pocket", ai: false, icon: IconGem, open: () => openRoller("trinket") },
    { id: "weather", group: "make", label: "Weather", hint: "by climate and season", ai: false, icon: IconWeather, open: openWeather },
    stats ? { id: "wilderness", group: "make", label: "Wilderness encounter", hint: "what the party meets on the road", ai: false, icon: IconCompassRose, open: () => openGenerator("wilderness") } : null,
  ];
  return rows.filter((row): row is ShelfRow => row !== null);
};
