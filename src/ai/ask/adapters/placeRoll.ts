/**
 * The Tavern's and the Shop's Roll route (#1449 round 4b, design frames 02 and 03), as pure logic: a place drawn from the
 * Grimoire Tables book with no model, as rows the DM picks at before anything is saved. `tavernAskAdapter.ts` wires the
 * reads (tables, items, people, places) and the saves; this file holds what is rolled and how it is written.
 *
 *  - Tavern: two name rows (shown together as "The {first} {second}"), a feature, a keeper.
 *  - Shop: the family it is named for (shown as "{family}'s {kind}"), its kind, a quirk, a keeper and its stock. The stock
 *    has no die: it follows the kind, the real items the kind's draft marked (`stock` on the entry, conceptual keys),
 *    those of them the campaign's own books hold, at most five. A kind with none resolving makes a shop with no stock.
 *  - Keeper: a rolled NPC (`rollNpc`), its own row with a die and a pin, created together with the place. The NPC the card
 *    named is the keeper instead and has no die. Emptying the row means no keeper.
 *
 * Every row is a pure function of (its table, its seed). The one thing held outside the rows is the NPC a keeper row stands
 * for (its quirk, voice and backstory do not fit a row's text): it is remembered by the row's text, and a keeper row the DM
 * typed over becomes a person with just that name and occupation.
 */
import { partSeed, rollTablePart, rollTableText, stockOf, type FindTable } from "@/ai/ask/rollers/tableRoll";
import { NAMES_BOOK, npcRowFromParts, rollNamePart, rollNpc, type NpcRollEnv } from "@/ai/ask/adapters/npcRoll";
import { titleFromTemplate, type RollNeedsBook, type RolledPart } from "@/lib/ask/askRoll";
import { hasBases } from "@/rules/items/heldItem";
import { BOOK_TABLE, sourceLine, TABLES_BOOK } from "@/lib/rollTables/tablesBook";
import type { ItemIndexEntry } from "@/types/item.types";

export type PlaceRollKind = "tavern" | "shop";

/** The most wares a rolled shop starts with: the shop's own page is where its stock grows. */
export const MAX_STOCK = 5;
/** What the stock row says when nothing the kind names is in the campaign's books. */
export const NO_STOCK = "Add stock from the shop's page";

/** A catalogue item a stock key resolved to: its reference id (`itemRefColumns` reads it) and its name. */
export interface StockItem {
  id: string;
  name: string;
}

export interface PlaceRollEnv {
  find: FindTable;
  /** The reads the keeper's roll and a shop's name need (the NPC card's own). */
  npc: NpcRollEnv;
  /** The NPC the card named to keep the place: kept as it is, not rolled. */
  keeper: { id: string; name: string } | null;
  /** The visible catalogue item a shop-kind `stock` key resolves to in this campaign's books, or null. */
  itemFor(key: string): StockItem | null;
}

/** Who keeps the place, as Create must write it. */
export type KeeperPlan =
  | { kind: "none" }
  | { kind: "existing"; id: string }
  | { kind: "new"; row: ReturnType<typeof npcRowFromParts> };

/** What Create writes, from the rows as they stand. */
export interface PlacePlan {
  name: string;
  /** Plain sentences for the description. */
  description: string;
  keeper: KeeperPlan;
  /** The catalogue items the shop starts with (none for a tavern, for a typed-over stock row, and exactly the row's wares otherwise; or when none resolve). */
  stock: StockItem[];
}

export type PlaceRolled =
  | { ok: true; parts: RolledPart[]; reroll: (key: string, seed: number, parts: readonly RolledPart[]) => RolledPart; plan: (parts: readonly RolledPart[]) => PlacePlan }
  | { ok: false; needsBook: RollNeedsBook }
  | { ok: false; error: string };

/** The headline of each kind, `{key}` standing for the row of that key. */
export const PLACE_TITLE: Record<PlaceRollKind, string> = {
  tavern: "The {name_first} {name_second}",
  shop: "{family}'s {kind}",
};

const TAVERN_PARTS = [
  { key: "name_first", label: "First word", tableId: BOOK_TABLE.tavernNameFirst },
  { key: "name_second", label: "Second word", tableId: BOOK_TABLE.tavernNameSecond },
  { key: "feature", label: "Known for", tableId: BOOK_TABLE.tavernFeatures },
] as const;

const SHOP_QUIRK = { key: "quirk", label: "Quirk", tableId: BOOK_TABLE.shopQuirks } as const;

const text = (parts: readonly RolledPart[], key: string): string => {
  const found = parts.find((p) => p.key === key);
  return found === undefined ? "" : found.value.trim();
};

/** A kind entry reads "Chandler: candles, rope, ..."; the kind is what comes before the first colon. */
export function kindName(label: string): string {
  const colon = label.indexOf(":");
  return (colon === -1 ? label : label.slice(0, colon)).trim();
}

/** The rolled sentence as a sentence: one full stop at its end. */
const sentence = (value: string): string => (value === "" || /[.!?]$/.test(value) ? value : `${value}.`);

/** The keeper row's text: "Mira Venn, ferryman"; a keeper typed over is read back from it the same way. */
const keeperValue = (name: string, occupation: string): string => (occupation === "" ? name : `${name}, ${occupation}`);

export function rollPlace(kind: PlaceRollKind, env: PlaceRollEnv, seed: number): PlaceRolled {
  const tableIds = kind === "tavern" ? TAVERN_PARTS.map((p) => p.tableId) : [BOOK_TABLE.shopKinds, SHOP_QUIRK.tableId];
  if (tableIds.some((id) => env.find(id) === null)) return { ok: false, needsBook: TABLES_BOOK };
  if (kind === "shop" && env.npc.names.cultures.length === 0) return { ok: false, needsBook: NAMES_BOOK };

  // The NPC behind each keeper row, by the row's text: pure in the seed, remembered so Create saves the whole person.
  const keepers = new Map<string, ReturnType<typeof npcRowFromParts>>();

  /** A rolled keeper row, or why the NPC could not be rolled (its tables or the names book are not switched on). */
  function rollKeeper(partSeedValue: number): { part: RolledPart } | Exclude<PlaceRolled, { ok: true }> {
    const rolled = rollNpc(env.npc, { name: "", race: "", role: "" }, partSeedValue);
    if (!rolled.ok) return "needsBook" in rolled ? { ok: false, needsBook: rolled.needsBook } : { ok: false, error: rolled.error };
    const row = npcRowFromParts(rolled.parts);
    const value = keeperValue(row.name, typeof row.occupation === "string" ? row.occupation : "");
    keepers.set(value, row);
    return { part: { key: "keeper", label: "Kept by", value, source: "Grimoire Tables · NPC", rollable: true, optional: true } };
  }

  const givenKeeper = (): RolledPart => ({ key: "keeper", label: "Kept by", value: env.keeper === null ? "" : env.keeper.name, source: null, rollable: false, optional: true });

  // The items behind each stock row, by the row's text (as the keepers are): a pinned Stock row keeps its wares when the kind is rerolled.
  const stocks = new Map<string, StockItem[]>();

  /** The wares of a kind: the items its entry's `stock` marks that this campaign's books hold, in draft order, at most five. */
  function stockFor(kindValue: string): { value: string; items: StockItem[] } {
    const entries = env.find(BOOK_TABLE.shopKinds)?.entries ?? [];
    const entry = entries.find((e) => kindName(e.label) === kindValue);
    const keys = entry === undefined ? [] : stockOf(entry) ?? [];
    const items = keys.flatMap((key) => env.itemFor(key) ?? []).slice(0, MAX_STOCK);
    return { value: items.length === 0 ? NO_STOCK : items.map((i) => i.name).join(", "), items };
  }

  function stockPart(kindValue: string): RolledPart {
    const wares = stockFor(kindValue);
    stocks.set(wares.value, wares.items);
    return { key: "stock", label: "Stock", value: wares.value, source: sourceLine("Shop kinds"), rollable: false, follows: "kind", optional: true };
  }

  function kindPart(partSeedValue: number): RolledPart | null {
    const rolled = rollTableText(env.find, BOOK_TABLE.shopKinds, partSeedValue);
    if (rolled === null) return null;
    return { key: "kind", label: "Kind of shop", value: kindName(rolled.text), source: sourceLine(rolled.tableName), rollable: true };
  }

  function familyPart(partSeedValue: number): RolledPart | null {
    const named = rollNamePart(env.npc.names, "", partSeedValue, "family");
    return named === null ? null : { ...named, key: "family", label: "Named for" };
  }

  const rolledKeeper = env.keeper === null ? rollKeeper(partSeed(seed, "keeper")) : { part: givenKeeper() };
  if (!("part" in rolledKeeper)) return rolledKeeper;
  const keeper = rolledKeeper.part;

  const parts: RolledPart[] = [];
  if (kind === "tavern") {
    for (const spec of TAVERN_PARTS) {
      const part = rollTablePart(env.find, spec, partSeed(seed, spec.key));
      if (part === null) return { ok: false, needsBook: TABLES_BOOK };
      parts.push(part);
    }
  } else {
    const family = familyPart(partSeed(seed, "family"));
    if (family === null) return { ok: false, error: "The culture this name comes from has too few parts to build one." };
    const rolledKind = kindPart(partSeed(seed, "kind"));
    const quirk = rollTablePart(env.find, SHOP_QUIRK, partSeed(seed, "quirk"));
    if (rolledKind === null || quirk === null) return { ok: false, needsBook: TABLES_BOOK };
    parts.push(family, rolledKind, quirk);
  }
  parts.push(keeper);
  if (kind === "shop") parts.push(stockPart(text(parts, "kind")));

  function reroll(key: string, newSeed: number, current: readonly RolledPart[]): RolledPart {
    const part = current.find((p) => p.key === key);
    if (part === undefined) return { key, label: key, value: "", source: null, rollable: false };
    if (key === "stock") return stockPart(text(current, "kind"));
    if (!part.rollable) return part;
    if (key === "keeper") {
      const next = rollKeeper(newSeed);
      return "part" in next ? next.part : part;
    }
    if (key === "family") return familyPart(newSeed) ?? part;
    if (key === "kind") return kindPart(newSeed) ?? part;
    const spec = kind === "tavern" ? TAVERN_PARTS.find((p) => p.key === key) : key === "quirk" ? SHOP_QUIRK : undefined;
    return (spec && rollTablePart(env.find, spec, newSeed)) || part;
  }

  function keeperPlan(current: readonly RolledPart[]): KeeperPlan {
    const value = text(current, "keeper");
    if (env.keeper !== null && value === env.keeper.name) return { kind: "existing", id: env.keeper.id };
    const rolled = keepers.get(value);
    if (rolled !== undefined) return { kind: "new", row: rolled };
    // Typed over: "Name, occupation" is all that is known of them.
    const comma = value.indexOf(",");
    const name = (comma === -1 ? value : value.slice(0, comma)).trim();
    const occupation = comma === -1 ? "" : value.slice(comma + 1).trim();
    if (name === "") return { kind: "none" };
    return { kind: "new", row: { name, race: null, occupation: occupation === "" ? null : occupation, personality: null, voice: null, backstory: null } };
  }

  function plan(current: readonly RolledPart[]): PlacePlan {
    const name = titleFromTemplate(PLACE_TITLE[kind], current);
    if (kind === "tavern") {
      return { name, description: sentence(text(current, "feature")), keeper: keeperPlan(current), stock: [] };
    }
    const stock = current.find((p) => p.key === "stock");
    // A stock row the DM typed over (no table credited) is their words, not catalogue items: it goes in the description.
    const typed = stock !== undefined && stock.source === null ? text(current, "stock") : "";
    const items = stock !== undefined && stock.source !== null ? stocks.get(text(current, "stock")) ?? [] : [];
    const description = [sentence(text(current, "kind")), sentence(text(current, "quirk")), typed === "" ? "" : `Stock: ${sentence(typed)}`]
      .filter((line) => line !== "")
      .join(" ");
    return { name, description, keeper: keeperPlan(current), stock: items };
  }

  return { ok: true, parts, reroll, plan };
}

/** Where an item comes from, best first: the Grimoire Equipment book's mundane gear, then an SRD, then any other book or the DM's own. */
function sourceRank(entry: Pick<ItemIndexEntry, "source_document_key">): number {
  if (entry.source_document_key === "grimoire-bundled") return 0;
  return entry.source_document_key !== null && entry.source_document_key.startsWith("srd-") ? 1 : 2;
}

/**
 * The catalogue item each shop-stock key stands for, from the campaign's item index (already limited to the books the
 * campaign has switched on and to its edition): the first row of the best source, never one chosen with a base. A key no row
 * carries is null. The key is the draft's own mark (`conceptual_key`); nothing here matches an item by its name.
 */
export function stockIndex(entries: readonly Pick<ItemIndexEntry, "id" | "name" | "conceptual_key" | "source_document_key" | "bases">[]): (key: string) => StockItem | null {
  const best = new Map<string, { item: StockItem; rank: number }>();
  for (const entry of entries) {
    const key = entry.conceptual_key;
    if (key === undefined || key === null || hasBases(entry)) continue;
    const rank = sourceRank(entry);
    const held = best.get(key);
    if (held === undefined || rank < held.rank) best.set(key, { item: { id: entry.id, name: entry.name }, rank });
  }
  return (key) => best.get(key)?.item ?? null;
}
