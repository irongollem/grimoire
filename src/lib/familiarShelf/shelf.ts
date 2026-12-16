/**
 * The Familiar's shelf (#1449): what it offers before anything is said. A row is added by a source in `SOURCES`; a group
 * no source fills is not drawn. Roll tables are not a source: they are the DM's own data, read and searched by the
 * shelf itself.
 */
import type { Component } from "vue";
import type { GameFeature } from "@/systems/registry";
import type { RollOnlyId } from "@/lib/ask/askRoll";
import { analogRows } from "@/lib/familiarShelf/analogRows";
import { generatorRows } from "@/lib/familiarShelf/generatorRows";
import { advisorRows } from "@/lib/familiarShelf/advisorRows";
import type { AdvisorId } from "@/lib/ask/askAdvisor";
import { nameRow } from "@/lib/familiarShelf/nameRow";

export type ShelfGroup = "make" | "advise" | "roll";

export interface ShelfRow {
  id: string;
  group: ShelfGroup;
  label: string;
  hint?: string;
  /** Pressing it leads to a model: marked on screen, and only offered where words are. */
  ai: boolean;
  icon?: Component;
  open: () => void;
}

/** What a source may ask about the campaign, and the ways a row can open something. */
export interface ShelfContext {
  canAskInWords: boolean;
  offers: (feature: GameFeature) => boolean;
  /** What a page's Generate button calls. */
  openGenerator: (generatorId: string) => void;
  /** Opens a Name card in the thread. */
  openNames: () => void;
  /** Opens a rolled card straight on a generator that is only rolled (Rumour, Trinket). */
  openRoller: (id: RollOnlyId) => void;
  /** Opens the Weather card: today's sky for the party's place. */
  openWeather: () => void;
  /** Opens an advisor card (the Advise group): a form with a live answer, nothing filled in from a page. */
  openAdvisor: (id: AdvisorId) => void;
}

export type ShelfSource = (context: ShelfContext) => ShelfRow[];

/**
 * Order is the shelf's order within a group (design frame 01): Name, then the analog rows (NPC, Tavern, Shop, Hoard, Rumour, Trinket, Weather, Wilderness encounter),
 * which every stop of the AI slider shows, then the AI-marked generators that have no analog twin, which only Everything shows, then the Advise group's cards (every stop).
 */
const SOURCES: readonly ShelfSource[] = [nameRow, analogRows, generatorRows, advisorRows];

export const SHELF_GROUP_LABEL: Record<ShelfGroup, string> = { make: "Make", advise: "Advise", roll: "Roll a table" };

export function shelfRows(context: ShelfContext): ShelfRow[] {
  return SOURCES.flatMap((source) => source(context));
}
