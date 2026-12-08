// What is carried and stocked, and the changes of hands carried out (`_shared/agent/hands.ts`).
//
// Everything here is read and written with the service role, after the handler has checked the caller runs this
// campaign's table. So every query carries the campaign itself: an id the model supplies from another campaign is
// simply not found. Under the service role the database's own same-campaign checks on `party_inventory` and
// `npc_inventory` do not run (they key on `auth.uid()`), which is why nothing is written here from an id that was
// not first read back in this campaign.

import type { SupabaseClient } from "@supabase/supabase-js";
import { isUuid } from "../../../src/lib/library/contentIdentity.ts";
import { inventoryItemRef } from "../../../src/lib/itemRef.ts";
import { normalizeLibraryItem } from "../../../src/lib/items/normalizeLibraryItem.ts";
import { composeHeld, rowIdsOf } from "../../../src/rules/items/heldItem.ts";
import type { Item } from "../../../src/types/item.types.ts";
import { coinValue, formatCoins, loadCampaignCurrency, makeChange, parsePrice, type CurrencyConfig } from "../_shared/currency.ts";
import {
  MAX_CARRIED_SHOWN,
  MAX_LOOT_SHOWN,
  purseAfterGaining,
  purseAfterPaying,
  chestOf,
  chestPick,
  type Coins,
  type HandsChange,
  type ItemRef,
  type Loot,
  type Possessions,
  type Ware,
} from "../_shared/agent/hands.ts";

/** A thing in someone's keeping, as a row to move. */
export interface Held {
  rowId: string;
  name: string;
  quantity: number;
  ref: ItemRef;
}

/** The lookups a turn's tools make before they take a change, and how the changes are made once the turn is kept. */
export interface HandsStore {
  /** What the played character carries and what the place sells, with the campaign's coins. Throws when it cannot be read. */
  load(campaignId: string, memberId: string, placeId: string | null, beats: readonly { id: string; title: string }[]): Promise<{ possessions: Possessions; currency: CurrencyConfig }>;
  /**
   * A thing among a character's belongings, by name; null when they do not have it (or are not of this campaign). The
   * character is a recorded one (`npc_inventory`) or one of the rest of the party (`party_inventory`, `carried_by` them).
   */
  belonging(campaignId: string, characterId: string, thing: string): Promise<(Held & { owner: string }) | null>;
  /** The name of a character of this campaign as the party knows them, a recorded one or one of the party; null when there is none. */
  characterName(campaignId: string, characterId: string): Promise<string | null>;
  /** A thing the played character carries, by name. */
  carried(campaignId: string, memberId: string, thing: string): Promise<Held | null>;
  /** One of the campaign's own items, by id. */
  item(campaignId: string, itemId: string): Promise<{ name: string } | null>;
  /** One of a thing leaves the played character's pack (a potion drunk): the row goes when it was the last. False when they carry none. */
  useUpCarried(campaignId: string, memberId: string, thing: string): Promise<boolean>;
  /** Makes the change. Throws when it cannot be made; the caller keeps the turn either way. */
  apply(ctx: { campaignId: string; userId: string; memberId: string; memberName: string }, change: HandsChange): Promise<void>;
}

const refOf = (row: { item_id: unknown; library_item_id: unknown; base_library_item_id: unknown }): ItemRef => ({
  itemId: typeof row.item_id === "string" ? row.item_id : null,
  libraryItemId: typeof row.library_item_id === "string" ? row.library_item_id : null,
  baseLibraryItemId: typeof row.base_library_item_id === "string" ? row.base_library_item_id : null,
});

/** The reference columns a row of `party_inventory`, `npc_inventory` or a chat line holds for this reference. */
const columnsOf = (ref: ItemRef) => ({ item_id: ref.itemId, library_item_id: ref.libraryItemId, base_library_item_id: ref.baseLibraryItemId });

/** The whole reference string (`entry` or `entry@base`) of a reference, null for a plain named thing. */
const refString = (ref: ItemRef): string | null => inventoryItemRef(columnsOf(ref));

/**
 * The items these references name, an entry on a base composed (name, price, weight) under its reference: the shop and the
 * floor are read the way the app reads them. One read per table for the entries and the bases together.
 */
export async function composedItems(admin: SupabaseClient, refs: readonly string[]): Promise<Map<string, Item>> {
  const ids = rowIdsOf(refs);
  const customIds = ids.filter((id) => isUuid(id));
  const libraryIds = ids.filter((id) => !isUuid(id));
  const [own, shared] = await Promise.all([
    customIds.length === 0 ? Promise.resolve({ data: [], error: null }) : admin.from("items").select("*").in("id", customIds),
    libraryIds.length === 0 ? Promise.resolve({ data: [], error: null }) : admin.from("library_items").select("*").in("id", libraryIds),
  ]);
  if (own.error) throw own.error;
  if (shared.error) throw shared.error;
  const rows = new Map<string, Item>();
  for (const row of own.data ?? []) rows.set(row.id as string, row as Item);
  for (const row of shared.data ?? []) rows.set(row.id as string, normalizeLibraryItem(row));
  return new Map(composeHeld(refs, rows).map((item) => [item.id, item]));
}

/** The row an NPC already holds of this item on this base (the pocket a second one joins), if any. */
async function twinOf(admin: SupabaseClient, campaignId: string, npcId: string, ref: ItemRef): Promise<{ data: { id: unknown; quantity: unknown } | null; error: { message: string } | null }> {
  let query = admin.from("npc_inventory").select("id, quantity").eq("npc_id", npcId).eq("campaign_id", campaignId);
  query = ref.itemId !== null ? query.eq("item_id", ref.itemId) : query.eq("library_item_id", ref.libraryItemId as string);
  query = ref.baseLibraryItemId !== null ? query.eq("base_library_item_id", ref.baseLibraryItemId) : query.is("base_library_item_id", null);
  return query.limit(1).maybeSingle();
}

/**
 * Who holds things under an id: a recorded character, whose belongings are `npc_inventory` rows, or one of the party,
 * whose pack is the `party_inventory` rows they carry (#1397: a stolen cookie could not be handed to Chicory, a
 * companion, because only recorded characters were looked up). Null when the id is neither, in this campaign.
 */
type Holder = { kind: "npc"; name: string } | { kind: "member"; name: string };

async function holderOf(admin: SupabaseClient, campaignId: string, characterId: string): Promise<Holder | null> {
  const [npc, member] = await Promise.all([
    admin.from("npcs").select("name, disguise_name, is_revealed").eq("id", characterId).eq("campaign_id", campaignId).maybeSingle(),
    admin.from("party_members").select("name").eq("id", characterId).eq("campaign_id", campaignId).maybeSingle(),
  ]);
  if (npc.error) throw npc.error;
  if (member.error) throw member.error;
  if (npc.data) {
    // A character still in disguise is named by the disguise: the line goes on the player's page.
    const d = npc.data;
    return { kind: "npc", name: typeof d.disguise_name === "string" && d.disguise_name !== "" && d.is_revealed !== true ? d.disguise_name : (d.name as string) };
  }
  return member.data ? { kind: "member", name: member.data.name as string } : null;
}

/** A name as an exact, case-blind match: the wildcards a model might type are taken as letters. */
const exactly = (name: string): string => name.replace(/[%_\\]/g, "\\$&");

function asCoins(raw: unknown): Coins {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const out: Coins = {};
  for (const [key, count] of Object.entries(raw)) if (typeof count === "number" && Number.isInteger(count) && count > 0) out[key] = count;
  return out;
}

export function coinValuesOf(currency: CurrencyConfig): Map<string, number> {
  return new Map(currency.denominations.map((d) => [d.key, d.value]));
}

export function makeHandsStore(admin: SupabaseClient): HandsStore {
  async function purseOf(campaignId: string, memberId: string): Promise<Coins> {
    const { data, error } = await admin.from("party_members").select("coins").eq("id", memberId).eq("campaign_id", campaignId).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("the played character is not of this campaign");
    return asCoins(data.coins);
  }

  async function intoPack(ctx: { campaignId: string; userId: string; memberId: string }, thing: { name: string; quantity: number; ref: ItemRef }): Promise<void> {
    const { error } = await admin.from("party_inventory").insert({
      campaign_id: ctx.campaignId,
      user_id: ctx.userId,
      ...columnsOf(thing.ref),
      name: thing.name,
      quantity: thing.quantity,
      carried_by: ctx.memberId,
      location: "backpack",
    });
    if (error) throw error;
  }

  /** Takes `quantity` off a row, removing it when none is left. */
  async function takeFrom(table: "npc_inventory" | "party_inventory", campaignId: string, held: Held, quantity: number): Promise<void> {
    const left = held.quantity - quantity;
    const write = left > 0
      ? await admin.from(table).update({ quantity: left }).eq("id", held.rowId).eq("campaign_id", campaignId)
      : await admin.from(table).delete().eq("id", held.rowId).eq("campaign_id", campaignId);
    if (write.error) throw write.error;
  }

  const store: HandsStore = {
    async load(campaignId, memberId, placeId, beats) {
      // The coins first: a ware's price is read in them.
      const currency = await loadCampaignCurrency(admin, campaignId);
      const [purse, pack, wares, loot] = await Promise.all([
        purseOf(campaignId, memberId),
        admin.from("party_inventory").select("name, quantity", { count: "exact" }).eq("campaign_id", campaignId).eq("carried_by", memberId).gt("quantity", 0).order("name").limit(MAX_CARRIED_SHOWN),
        placeId === null ? Promise.resolve([] as Ware[]) : waresAt(admin, campaignId, placeId, currency),
        lootWithin(admin, campaignId, placeId, beats),
      ]);
      if (pack.error) throw pack.error;
      const carried = (pack.data ?? []).map((r) => ({ name: r.name as string, quantity: r.quantity as number }));
      return { possessions: { carried, more: Math.max(0, (pack.count ?? carried.length) - carried.length), purse, wares, loot }, currency };
    },

    async belonging(campaignId, characterId, thing) {
      const holder = await holderOf(admin, campaignId, characterId);
      if (holder === null) return null;
      if (holder.kind === "member") {
        const held = await store.carried(campaignId, characterId, thing);
        return held === null ? null : { ...held, owner: holder.name };
      }
      const row = await admin.from("npc_inventory").select("id, name, quantity, item_id, library_item_id, base_library_item_id").eq("npc_id", characterId).eq("campaign_id", campaignId).ilike("name", exactly(thing)).gt("quantity", 0).limit(1).maybeSingle();
      if (row.error) throw row.error;
      if (!row.data) return null;
      return { rowId: row.data.id as string, name: row.data.name as string, quantity: row.data.quantity as number, ref: refOf(row.data), owner: holder.name };
    },

    async characterName(campaignId, characterId) {
      const holder = await holderOf(admin, campaignId, characterId);
      return holder === null ? null : holder.name;
    },

    async carried(campaignId, memberId, thing) {
      const { data, error } = await admin.from("party_inventory").select("id, name, quantity, item_id, library_item_id, base_library_item_id").eq("carried_by", memberId).eq("campaign_id", campaignId).ilike("name", exactly(thing)).gt("quantity", 0).limit(1).maybeSingle();
      if (error) throw error;
      return data ? { rowId: data.id as string, name: data.name as string, quantity: data.quantity as number, ref: refOf(data) } : null;
    },

    async useUpCarried(campaignId, memberId, thing) {
      const held = await this.carried(campaignId, memberId, thing);
      if (held === null) return false;
      const write = held.quantity > 1
        ? await admin.from("party_inventory").update({ quantity: held.quantity - 1 }).eq("id", held.rowId).eq("campaign_id", campaignId)
        : await admin.from("party_inventory").delete().eq("id", held.rowId).eq("campaign_id", campaignId);
      if (write.error) throw write.error;
      return true;
    },

    async item(campaignId, itemId) {
      const { data, error } = await admin.from("items").select("name").eq("id", itemId).eq("campaign_id", campaignId).maybeSingle();
      if (error) throw error;
      return data ? { name: data.name as string } : null;
    },

    async apply(ctx, change) {
      const { campaignId, memberId } = ctx;
      switch (change.kind) {
        case "to_player": {
          const giver = await holderOf(admin, campaignId, change.from.id);
          const held = await store.belonging(campaignId, change.from.id, change.thing);
          if (giver === null || held === null) throw new Error("the giver no longer has the thing");
          const quantity = Math.min(change.quantity, held.quantity);
          // Into the pack first, out of the giver's pockets second: a failure between the two loses nothing.
          await intoPack(ctx, { name: held.name, quantity, ref: held.ref });
          await takeFrom(giver.kind === "member" ? "party_inventory" : "npc_inventory", campaignId, held, quantity);
          return;
        }
        case "from_player": {
          const held = await store.carried(campaignId, memberId, change.thing);
          if (held === null) throw new Error("the played character no longer has the thing");
          const quantity = Math.min(change.quantity, held.quantity);
          const receiver = await holderOf(admin, campaignId, change.to.id);
          if (receiver === null) throw new Error("the receiver is no longer of this campaign");
          if (receiver.kind === "member") {
            // Into the companion's pack: a row of their own, as anything put in a pack is (`intoPack`).
            await intoPack({ ...ctx, memberId: change.to.id }, { name: held.name, quantity, ref: held.ref });
            await takeFrom("party_inventory", campaignId, held, quantity);
            return;
          }
          // One row per item for a character: a second of the same item joins the first.
          // The same item on the same base: a Flame Tongue longsword does not join a Flame Tongue greatsword.
          const twin = refString(held.ref) === null
            ? null
            : await twinOf(admin, campaignId, change.to.id, held.ref);
          if (twin?.error) throw twin.error;
          const write = twin?.data
            ? await admin.from("npc_inventory").update({ quantity: (twin.data.quantity as number) + quantity }).eq("id", twin.data.id as string).eq("campaign_id", campaignId)
            : await admin.from("npc_inventory").insert({ campaign_id: campaignId, user_id: ctx.userId, npc_id: change.to.id, ...columnsOf(held.ref), name: held.name, quantity });
          if (write.error) throw write.error;
          await takeFrom("party_inventory", campaignId, held, quantity);
          return;
        }
        case "take":
          await intoPack(ctx, { name: change.thing, quantity: change.quantity, ref: change.ref });
          return;
        case "loot": {
          // The placement is read again, in this campaign and still untaken: found once, by whoever got there first.
          const placed = await admin.from("loot_placements").select("id, kind, quest_id, beat_id, source_type, source_id, item_id, library_item_id, base_library_item_id, quantity, label, payload").eq("id", change.placementId).eq("campaign_id", campaignId).is("dispatched_at", null).maybeSingle();
          if (placed.error) throw placed.error;
          if (!placed.data) throw new Error("the placed thing is no longer there to be found");
          // The campaign keeps its books the way a Dungeon Master handing it out does: a line in the campaign's log
          // that the placement points at, already claimed by the character (the same shape `dispatch_loot` and
          // `claim_item_drop` leave behind), so the DM's loot panel shows it as given and it cannot be given twice.
          const base = { quest_id: placed.data.quest_id, beat_id: placed.data.beat_id, quest_loot_entry_id: placed.data.id, source_type: placed.data.source_type, source_id: placed.data.source_id, claimed_by_user_id: ctx.userId, claimed_by_name: ctx.memberName, claimed_party_member_id: memberId };
          const metadata = change.coins !== null
            ? { ...base, label: change.thing === "" ? null : change.thing, coins: change.coins }
            : { ...base, ...columnsOf(change.ref), item_name: change.thing, quantity: change.quantity, quantity_remaining: 0, claims: [{ user_id: ctx.userId, name: ctx.memberName, party_member_id: memberId, quantity: change.quantity }], is_container: false };
          const logged = await admin.from("campaign_messages").insert({
            campaign_id: campaignId, user_id: ctx.userId, sender_name: "The table",
            message: change.coins !== null ? `${ctx.memberName} found ${formatCoins(change.coins, await loadCampaignCurrency(admin, campaignId))}` : `${ctx.memberName} found ${change.quantity > 1 ? `${change.quantity}x ` : ""}${change.thing}`,
            type: change.coins !== null ? "currency_drop" : "item_drop", metadata,
          }).select("id").single();
          if (logged.error) throw logged.error;
          const marked = await admin.from("loot_placements").update({ dispatch_message_id: logged.data.id as string, dispatched_at: new Date().toISOString() }).eq("id", change.placementId).eq("campaign_id", campaignId).is("dispatched_at", null).select("id");
          if (marked.error) throw marked.error;
          // Someone else took it between the read and the mark: nothing is handed out twice.
          if ((marked.data ?? []).length === 0) throw new Error("the placed thing was taken meanwhile");
          if (change.coins !== null) {
            const purse = await purseOf(campaignId, memberId);
            const { error } = await admin.from("party_members").update({ coins: purseAfterGaining(purse, change.coins) }).eq("id", memberId).eq("campaign_id", campaignId);
            if (error) throw error;
          } else {
            await intoPack(ctx, { name: change.thing, quantity: change.quantity, ref: change.ref });
          }
          return;
        }
        case "chest": {
          // Read again, in this campaign and still unopened: a chest is opened once, by whoever got there first.
          const placed = await admin.from("loot_placements").select("id, kind, quest_id, beat_id, source_type, source_id, payload").eq("id", change.placementId).eq("campaign_id", campaignId).eq("kind", "loot_chest").is("dispatched_at", null).maybeSingle();
          if (placed.error) throw placed.error;
          if (!placed.data) throw new Error("the chest is no longer there to be opened");
          const chest = chestOf(placed.data.payload);
          const picked = chest === null ? null : chestPick(chest, change.things.map((t) => t.atomId));
          // What is handed out is what the chest holds now, not what the turn was told it held.
          if (picked === null || !picked.ok) throw new Error("the chest no longer holds what was taken from it");
          // The campaign's books, the way a Dungeon Master dropping the chest and the players claiming from it leave
          // them: a chest line in the campaign's log with the claims on it, which the placement points at. Its cap is
          // what was taken, so the chest reads as emptied and nobody can claim what was left in it.
          const payload = placed.data.payload as Record<string, unknown>;
          const at = new Date().toISOString();
          const logged = await admin.from("campaign_messages").insert({
            campaign_id: campaignId, user_id: ctx.userId, sender_name: "The table",
            message: `${ctx.memberName} opened a chest`,
            type: "loot_chest",
            metadata: {
              loot_table_id: typeof payload.loot_table_id === "string" ? payload.loot_table_id : null,
              loot_table_name: typeof payload.loot_table_name === "string" ? payload.loot_table_name : "",
              chest_image_url: typeof payload.chest_image_url === "string" ? payload.chest_image_url : null,
              rolled_atoms: payload.rolled_atoms,
              claims_total: picked.value.length,
              claims: picked.value.map((t) => ({ atom_id: t.atomId, claimed_by_user_id: ctx.userId, claimed_by_name: ctx.memberName, claimed_at: at })),
              quest_id: placed.data.quest_id, beat_id: placed.data.beat_id, quest_loot_entry_id: placed.data.id, source_type: placed.data.source_type, source_id: placed.data.source_id,
            },
          }).select("id").single();
          if (logged.error) throw logged.error;
          const marked = await admin.from("loot_placements").update({ dispatch_message_id: logged.data.id as string, dispatched_at: at }).eq("id", change.placementId).eq("campaign_id", campaignId).is("dispatched_at", null).select("id");
          if (marked.error) throw marked.error;
          if ((marked.data ?? []).length === 0) throw new Error("the chest was opened meanwhile");
          let gained: Coins = {};
          for (const thing of picked.value) {
            if (thing.coins !== null) gained = purseAfterGaining(gained, thing.coins);
            else await intoPack(ctx, { name: thing.name, quantity: 1, ref: thing.ref });
          }
          if (Object.keys(gained).length > 0) {
            const purse = await purseOf(campaignId, memberId);
            const { error } = await admin.from("party_members").update({ coins: purseAfterGaining(purse, gained) }).eq("id", memberId).eq("campaign_id", campaignId);
            if (error) throw error;
          }
          return;
        }
        case "pay":
        case "gain":
        case "buy": {
          const currency = await loadCampaignCurrency(admin, campaignId);
          const purse = await purseOf(campaignId, memberId);
          const next = change.kind === "gain"
            ? purseAfterGaining(purse, change.coins)
            : purseAfterPaying(purse, change.kind === "buy" ? change.price : change.coins, coinValuesOf(currency), (value) => makeChange(value, currency));
          // The purse may have changed since the tool looked: what it can no longer pay is not paid, and not bought.
          if (next === null) throw new Error("the purse no longer covers it");
          const { error } = await admin.from("party_members").update({ coins: next }).eq("id", memberId).eq("campaign_id", campaignId);
          if (error) throw error;
          if (change.kind === "buy") await intoPack(ctx, { name: change.thing, quantity: change.quantity, ref: change.ref });
          return;
        }
      }
    },
  };
  return store;
}

/** What a place sells, when it is a place of this campaign with wares on show: each with the shop's own price. */
async function waresAt(admin: SupabaseClient, campaignId: string, placeId: string, currency: CurrencyConfig): Promise<Ware[]> {
  const place = await admin.from("locations").select("id").eq("id", placeId).eq("campaign_id", campaignId).maybeSingle();
  if (place.error) throw place.error;
  if (!place.data) return [];
  const stock = await admin.from("store_items").select("item_id, library_item_id, base_library_item_id, price_override, sort_order").eq("location_id", placeId).eq("visible", true).order("sort_order").limit(60);
  if (stock.error) throw stock.error;
  const rows = stock.data ?? [];
  // An entry on a base is named and priced as the thing held (the base's cost plus the rarity's), not as the bare entry.
  const known = await composedItems(admin, rows.flatMap((r) => inventoryItemRef(r) ?? []));
  return rows.flatMap((r): Ware[] => {
    const ref = refOf(r);
    const key = refString(ref);
    const item = key === null ? undefined : known.get(key);
    if (!item) return [];
    const override = typeof r.price_override === "string" && r.price_override.trim() !== "" ? r.price_override : null;
    const priceText = override ?? item.cost;
    const price = priceText === null ? null : parsePrice(priceText, currency);
    return [{ name: item.name, ref, price: price !== null && coinValue(price, currency) > 0 ? price : null, priceText }];
  });
}

/**
 * What the campaign placed within the party's reach and nobody has taken: the loot of the place they stand in and of
 * the quest beats in play. Items, purses of coins, and chests rolled from a loot table when they were prepared.
 */
async function lootWithin(admin: SupabaseClient, campaignId: string, placeId: string | null, beats: readonly { id: string; title: string }[]): Promise<Loot[]> {
  const beatIds = beats.map((b) => b.id);
  if (placeId === null && beatIds.length === 0) return [];
  const anchors = [placeId === null ? null : `location_id.eq.${placeId}`, beatIds.length === 0 ? null : `beat_id.in.(${beatIds.join(",")})`].filter((a): a is string => a !== null);
  const found = await admin
    .from("loot_placements")
    .select("id, kind, item_id, library_item_id, base_library_item_id, quantity, label, payload, beat_id, sort_order, source_type")
    .eq("campaign_id", campaignId)
    .is("dispatched_at", null)
    .in("kind", ["item", "currency", "loot_chest"])
    .or(anchors.join(","))
    .order("sort_order")
    .limit(MAX_LOOT_SHOWN + 1);
  if (found.error) throw found.error;
  const rows = found.data ?? [];
  const names = new Map([...(await composedItems(admin, rows.flatMap((r) => inventoryItemRef(r) ?? []))).entries()].map(([id, item]) => [id, item.name]));
  const titles = new Map(beats.map((b) => [b.id, b.title]));
  return rows.flatMap((r): Loot[] => {
    const beat = typeof r.beat_id === "string" ? titles.get(r.beat_id) : undefined;
    const where = beat === undefined ? null : beat;
    // The loot of a fight that is over says who has it (`encounterLoot.ts`).
    const note = r.source_type === "encounter_loot" ? (r.payload as { held?: unknown; fight?: unknown } | null) : null;
    const by = note === null ? null : note.held === "fallen" ? ("fallen" as const) : note.held === "yielded" ? ("yielded" as const) : null;
    const held: Pick<Loot, "held"> = note === null || by === null ? {} : { held: { by, fight: typeof note.fight === "string" ? note.fight : "" } };
    if (r.kind === "loot_chest") {
      const chest = chestOf(r.payload);
      // A chest nothing can be taken from is not a find.
      if (chest === null) return [];
      const table = (r.payload as { loot_table_name?: unknown } | null)?.loot_table_name;
      return [{ id: r.id as string, name: typeof table === "string" ? table.trim() : "", quantity: 1, ref: { itemId: null, libraryItemId: null, baseLibraryItemId: null }, coins: null, beat: where, chest }];
    }
    if (r.kind === "currency") {
      const coins = asCoins((r.payload as { coins?: unknown } | null)?.coins);
      if (Object.keys(coins).length === 0) return [];
      return [{ id: r.id as string, name: typeof r.label === "string" ? r.label.trim() : "", quantity: 1, ref: { itemId: null, libraryItemId: null, baseLibraryItemId: null }, coins, beat: where, ...held }];
    }
    const ref = refOf(r);
    const key = refString(ref);
    const name = key === null ? undefined : names.get(key);
    // An item that no longer exists cannot be found.
    if (name === undefined) return [];
    return [{ id: r.id as string, name, quantity: r.quantity as number, ref, coins: null, beat: where, ...held }];
  });
}

/** A purse or a price in words, in the campaign's coins. */
export const coinsText = (currency: CurrencyConfig) => (coins: Coins): string => formatCoins(coins, currency);
