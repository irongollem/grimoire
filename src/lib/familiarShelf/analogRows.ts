/**
 * The shelf's analog Make rows beside Names (#1449, design frame 01): NPC, Rumour, Trinket and Weather, in the design's
 * order. None asks a model, so they are offered at every stop of the AI slider and carry no AI mark. NPC opens its own
 * card (Roll is its free route; the AI-only fields are the card's to hide); Rumour and Trinket open straight on a rolled
 * card; Weather opens the weather card, which reads the calendar. Tavern, Shop, Hoard and the wilderness encounter are
 * round 4b's and draw nothing yet.
 */
import { IconGem, IconMessage, IconNavNpcs, IconWeather } from "@/lib/icons";
import type { ShelfSource } from "@/lib/familiarShelf/shelf";

export const analogRows: ShelfSource = ({ openGenerator, openRoller, openWeather }) => [
  { id: "npc", group: "make", label: "NPC", hint: "a person, rolled from tables", ai: false, icon: IconNavNpcs, open: () => openGenerator("npc") },
  { id: "rumour", group: "make", label: "Rumour", hint: "something people say", ai: false, icon: IconMessage, open: () => openRoller("rumour") },
  { id: "trinket", group: "make", label: "Trinket", hint: "a small thing from a pocket", ai: false, icon: IconGem, open: () => openRoller("trinket") },
  { id: "weather", group: "make", label: "Weather", hint: "by climate and season", ai: false, icon: IconWeather, open: openWeather },
];
