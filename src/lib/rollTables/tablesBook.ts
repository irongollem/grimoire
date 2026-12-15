/**
 * The Grimoire Tables book (#1449): the library roll tables the composite generators (NPC, Trinket, Rumour, and in round 4b
 * Tavern, Shop, Hoard, Wilderness encounter) roll over. The ids are `scripts/tables/build-migration.mjs`'s stable ids (the
 * draft file's stem, hyphens to underscores, under `grimoire_tables_`); the book is switched on per campaign like any book.
 * Composites read these tables, never the DM's copies (ruling Q6): editing a copy changes nothing in a composite.
 */
import type { Habitat } from "@/lib/names/biome";

export const TABLES_BOOK = { slug: "grimoire-tables", title: "Grimoire Tables" } as const;

const id = (stem: string) => `grimoire_tables_${stem}`;

export const BOOK_TABLE = {
  occupations: id("occupations"),
  quirks: id("quirks"),
  voices: id("voices"),
  wants: id("wants"),
  backstoryHooks: id("backstory_hooks"),
  rumours: id("rumours"),
  trinkets: id("trinkets"),
  tavernNameFirst: id("tavern_name_first"),
  tavernNameSecond: id("tavern_name_second"),
  tavernFeatures: id("tavern_features"),
  shopKinds: id("shop_kinds"),
  shopQuirks: id("shop_quirks"),
  /** The wilderness encounter table of each habitat (`habitatFor`). */
  wilderness: {
    arctic: id("wilderness_arctic"),
    coast: id("wilderness_coast"),
    desert: id("wilderness_desert"),
    forest: id("wilderness_forest"),
    hills: id("wilderness_hills"),
    swamp: id("wilderness_swamp"),
  } satisfies Record<Habitat, string>,
} as const;

/** The name a table is credited under in small print: "Grimoire Tables · Quirks". */
export function sourceLine(tableName: string): string {
  return `${TABLES_BOOK.title} · ${tableName}`;
}
