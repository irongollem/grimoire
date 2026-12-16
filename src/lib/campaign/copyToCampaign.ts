import { JOIN_TABLES_REQUIRING_CAMPAIGN, type CopyJoinTable } from "@/lib/campaign/joinTables";
export type { CopyJoinTable };
import { reMintSecretIds } from "@/lib/tiptap/secretIds";
import { nobodyAudience } from "@/lib/reveal";
import { entryIdOf } from "@/lib/itemRef";
import { itemSpellIds, parseItemMechanics } from "@/rules/items/itemRules";
import { mapTableTokens } from "@/lib/campaign/rollEntryTransfer";
import { tableRefsOf, tableToken } from "@/lib/rollTables/refs";
import type { BulkScopeTable } from "@/composables/campaign/useBulkCampaignScope";

/**
 * The copy-to-campaign planner (#598, wave 1) — pure and Supabase-free so it can
 * be unit tested without mocking a client. `useCopyToCampaign.ts` does the
 * fetching this needs (source rows, referenced rows) and the actual insert;
 * this module only decides what the copy's row should look like.
 *
 * ## The visibility rule
 *
 * A referenced row travels with the copy when the target campaign can see it —
 * that is, when its `campaign_id` is NULL (general, visible everywhere) or equal
 * to the target campaign. A row scoped to some other campaign is dropped and
 * named. A reference whose row the copying account cannot read at all (absent
 * from `referenced` — RLS hid it, not just campaign scope) is also dropped.
 *
 * Library slugs (a species trait's `mechanics.grants.spells[].spell_id` may hold one) are shared
 * content, not a user's row: they always travel and are never looked up.
 *
 * ## No suffix
 *
 * The three existing same-scope duplicate actions — `ItemDetail.vue`'s
 * `cloneItem()` (appends " - Clone"), `MonsterDetail.vue`'s `duplicate()`
 * (appends " (copy)"), `ClassList.vue`'s `duplicate()` — all spread a row
 * client-side and create it in the *same* scope, where the original and the
 * copy now sit side by side and need a name that tells them apart. A copy to
 * another campaign answers a different question: it lands somewhere the
 * original is not, so nothing needs telling apart, and the name is free. Do not
 * add a suffix here -- that would be solving a problem this feature doesn't have.
 *
 * ## Copying a batch (#885)
 *
 * The eight tables above only point outward, at other tables, so a strictly
 * per-row planner was enough. NPCs and factions point at each other, mostly
 * through join tables (world_links, kin_links, npc_inventory, faction_npcs)
 * rather than columns, so
 * copying more than one at a time needs to see the whole batch, not one row.
 *
 * The nearest prior art is src/lib/locations/cloneLevel.ts, which expresses a
 * clone's internal relationships by *source* id and leaves resolving them to
 * its executor, because at planning time it has no ids for rows it hasn't
 * created yet. This module can do better, because it controls its own insert
 * payloads: buildCopySetPlan mints a uuid per copied row with
 * crypto.randomUUID() before anything is inserted, so a source-to-copy id map
 * exists at planning time. buildCopyPlan gained an optional idMap parameter so
 * a mint can be threaded in -- the eight original tables never pass one, so
 * their behaviour is exactly what it was.
 *
 * One rule covers every reference a batch touches, column or join row alike:
 *
 * 1. Points at a row in this batch -- rewrite to that row's minted id.
 * 2. Points at a row outside the batch -- the visibility rule above,
 *    unchanged: travels if the target campaign can see it, otherwise dropped
 *    and named.
 * 3. A join row travels only when both endpoints resolve by rule 1 or 2 -- a
 *    membership with one end missing is not a membership.
 *
 * npc_inventory is the one join table where an endpoint is a scalar reference
 * rather than the row's own identity: an inventory entry has its own name and
 * quantity, so a dangling item_id clears the field (rule 2, field-level, same
 * as clearScalarRef below) rather than dropping the whole entry. Every other
 * join table's two columns ARE the membership, so either one failing drops
 * the row (rule 3).
 *
 * A world link (#1084) is the one join table whose two ends are both identity
 * and neither may fall back to rule 2: it travels only when **both** ends are in
 * this batch, so a link from a copied NPC to a faction, place or item that stayed
 * behind is left out and named. A link also holds `campaign_id` NOT NULL and
 * names party members of its source campaign, so it never reaches the general
 * scope and its audience is cleared to `nobody`.
 *
 * Two tables never travel with a copy, because they record what happened at
 * a table rather than what the table is: player_npc_ratings,
 * npc_favors -- the same "never state or loot" line
 * cloneLevel.ts draws for a cloned level's rooms. faction_party_members never
 * travels either: a party belongs to a campaign, not to a copy of one.
 */

/** A row the copy points at, as seen from the copying account. */
export interface ReferencedRow {
  id: string;
  name: string;
  campaignId: string | null;
}

/** One reference that could not travel. */
export interface DroppedReference {
  /** Human label for the reference, e.g. "Linked spells". */
  label: string;
  /** Names of the rows left behind, in row order. */
  names: string[];
  /** True when whole list entries were removed rather than a field cleared. */
  removedEntries: boolean;
  /**
   * Singular/plural noun for one dropped entry — e.g. `{ singular: "granted
   * spell", plural: "granted spells" }`. Only rendered when `removedEntries`
   * is true (a whole-entry-count message needs its own noun to pluralise; a
   * field-cleared message reads off `label` and `names` instead), but set at
   * every producer below regardless, so the type never carries an
   * entry-shaped field that only half the producers remember to fill in.
   */
  entryNoun: { singular: string; plural: string };
  /**
   * Why the row could not travel, when the answer is not the ordinary one.
   *
   * Absent means the visibility rule (rule 2 in the module docstring): the row
   * points at something the target campaign cannot see. That is every producer
   * in this module but one, which is why it is absent rather than required --
   * unlike `entryNoun` above, absence here has a single, stated meaning rather
   * than being a field half the producers forgot.
   *
   * `"needs-campaign"` is the exception: a row in a join table whose own
   * `campaign_id` is NOT NULL (`JOIN_TABLES_REQUIRING_CAMPAIGN`) cannot exist
   * in the general scope at all, whatever it points at. Telling the DM their
   * inventory line "points at rows the target campaign cannot see" would be a
   * wrong explanation for a right outcome, and a wrong explanation is worse
   * than a terse one -- it sends them looking for a visibility problem that is
   * not there.
   */
  reason?: "needs-campaign";
}

export interface CopyPlan {
  /** Insert payload for the target table. */
  payload: Record<string, unknown>;
  dropped: DroppedReference[];
}

// ── Small shape helpers ─────────────────────────────────────────────────────

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter(isNonEmptyString) : [];
}

function unknownArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/**
 * Mirrors the discriminator `supabase/checks/content_integrity.sql:158-165`
 * uses to tell a user row's uuid from a shared-content slug (`srd_owlbear`):
 * a user row's id starts with 8 hex chars and a dash. Anything else is a
 * library slug — never looked up in a user table, always travels.
 */
const USER_ROW_ID = /^[0-9a-f]{8}-/i;
function isUserRowId(value: string): boolean {
  return USER_ROW_ID.test(value);
}

function isVisible(
  refId: string,
  targetCampaignId: string | null,
  referenced: ReadonlyMap<string, ReferencedRow>,
): boolean {
  const row = referenced.get(refId);
  if (!row) return false;
  return row.campaignId === null || row.campaignId === targetCampaignId;
}

/** Display name for a dropped reference. `referenced` may not carry a name for
 *  an id the copying account cannot read at all — RLS hid the row, not just
 *  campaign scope — so that case gets a placeholder rather than an empty string
 *  standing in for "we don't know." */
function referenceName(id: string, referenced: ReadonlyMap<string, ReferencedRow>): string {
  const row = referenced.get(id);
  if (row) return row.name;
  return "a row you no longer have access to";
}

/** The `spell_id`s a trait row's `mechanics.grants.spells` names (a species' spells live on its traits, #911). */
function traitSpellIds(row: Record<string, unknown>): string[] {
  const grants = (row.mechanics as { grants?: { spells?: unknown } } | null | undefined)?.grants;
  return unknownArray(grants?.spells).flatMap((entry) => {
    const id = entry && typeof entry === "object" ? (entry as { spell_id?: unknown }).spell_id : undefined;
    return isNonEmptyString(id) ? [id] : [];
  });
}

function filterArrayRef(
  ids: readonly string[],
  targetCampaignId: string | null,
  referenced: ReadonlyMap<string, ReferencedRow>,
): { kept: string[]; droppedNames: string[] } {
  const kept: string[] = [];
  const droppedNames: string[] = [];
  for (const id of ids) {
    if (isVisible(id, targetCampaignId, referenced)) kept.push(id);
    else droppedNames.push(referenceName(id, referenced));
  }
  return { kept, droppedNames };
}

function clearScalarRef(
  payload: Record<string, unknown>,
  column: string,
  targetCampaignId: string | null,
  referenced: ReadonlyMap<string, ReferencedRow>,
  label: string,
  dropped: DroppedReference[],
): void {
  const id = payload[column];
  if (!isNonEmptyString(id)) return;
  if (isVisible(id, targetCampaignId, referenced)) return;
  payload[column] = null;
  dropped.push({
    label,
    names: [referenceName(id, referenced)],
    removedEntries: false,
    entryNoun: { singular: label.toLowerCase(), plural: `${label.toLowerCase()}s` },
  });
}

/**
 * The name culture a species or faction pins (`name_culture_id`, #1449): a uuid is one of the account's roll tables, anything
 * else a library table's id, which is shared and always travels. A table copied in the same batch is followed to its copy;
 * one the target campaign can see stays; one it cannot is cleared and named, as any other dangling reference.
 */
function carryNameCulture(
  payload: Record<string, unknown>,
  idMap: ReadonlyMap<string, string> | undefined,
  targetCampaignId: string | null,
  referenced: ReadonlyMap<string, ReferencedRow>,
  dropped: DroppedReference[],
): void {
  const pin = payload.name_culture_id;
  if (!isNonEmptyString(pin) || !isUserRowId(pin)) return;
  const copied = idMap?.get(pin);
  if (copied) {
    payload.name_culture_id = copied;
    return;
  }
  clearScalarRef(payload, "name_culture_id", targetCampaignId, referenced, "Name culture", dropped);
}

/** Tables whose rows carry `source_document_key`/`source_record_key`/
 *  `source_revision` and therefore a `<table>_source_identity_unique` index on
 *  `(user_id, source_document_key, source_record_key)` — not scoped by
 *  campaign_id, so carrying these onto a copy of an imported row raises 23505.
 *  The copy is a fork of the import, not the import itself. */
const SOURCE_IDENTITY_TABLES = new Set<BulkScopeTable>(["items", "spells", "monsters", "species"]);

/** The account's own creature, item or NPC a roll table entry is (`RollTableEntry.ref`); null for a library one. */
function entryThing(rec: Record<string, unknown>): { table: "monsters" | "items" | "npcs"; id: string } | null {
  const ref = rec.ref as { kind?: unknown; id?: unknown } | null | undefined;
  if (!ref || !isNonEmptyString(ref.id)) return null;
  const table = ref.kind === "monster" ? "monsters" : ref.kind === "item" ? "items" : ref.kind === "npc" ? "npcs" : null;
  const id = entryIdOf(ref.id);
  return table && isUserRowId(id) ? { table, id } : null;
}

// ── referencedIds ────────────────────────────────────────────────────────────

/**
 * Which ids to look up, and in which table, before planning a copy of this
 * row. Keyed by referenced table name so the caller can batch one `.in()`
 * lookup per target table across a whole selection.
 *
 * The audience (`audience_members`) of `puzzle_rooms`, `npcs` and
 * `factions` is deliberately absent — each names the *source* campaign's
 * party members (or, for `audience: 'party'`, its party), a categorical clear
 * rather than a dangling-reference case (see `buildCopyPlan`), so none of them
 * is ever looked up.
 */
export function referencedIds(table: BulkScopeTable, row: Record<string, unknown>): Record<string, string[]> {
  switch (table) {
    case "items": {
      const ids = itemSpellIds(row.mechanics);
      return ids.length ? { spells: ids } : {};
    }
    case "monsters": {
      const id = row.lair_location_id;
      return isNonEmptyString(id) ? { locations: [id] } : {};
    }
    case "puzzle_rooms": {
      const out: Record<string, string[]> = {};
      if (isNonEmptyString(row.location_id)) out.locations = [row.location_id];
      if (isNonEmptyString(row.dungeon_feature_id)) out.dungeon_features = [row.dungeon_feature_id];
      return out;
    }
    case "loot_tables": {
      const out: Record<string, string[]> = {};
      const monsterIds = stringArray(row.monster_ids);
      if (monsterIds.length) out.monsters = monsterIds;
      const itemIds = unknownArray(row.entries)
        .map((e) => (e && typeof e === "object" ? (e as Record<string, unknown>) : null))
        .filter((e): e is Record<string, unknown> => e !== null && (e.type ?? "item") === "item")
        .map((e) => e.item_id)
        .filter(isNonEmptyString)
        // An entry may be held on a base (`entry@base`, #1359): the row to look up is the entry's; the base is a library item, shared and public.
        .map(entryIdOf);
      if (itemIds.length) out.items = itemIds;
      return out;
    }
    case "roll_tables": {
      const out: Record<string, string[]> = {};
      const add = (key: string, id: string) => void (out[key] = [...(out[key] ?? []), id]);
      for (const entry of unknownArray(row.entries)) {
        if (!entry || typeof entry !== "object") continue;
        const rec = entry as Record<string, unknown>;
        if (isNonEmptyString(rec.encounter_id)) add("encounters", rec.encounter_id);
        // A library table is shared and never looked up.
        if (isNonEmptyString(rec.label)) for (const id of tableRefsOf(rec.label).filter(isUserRowId)) add("roll_tables", id);
        const ref = entryThing(rec);
        if (ref) add(ref.table, ref.id);
      }
      return out;
    }
    // A species points at spells only through its trait rows (`traitReferencedIds`); its own reference is the culture it names.
    case "species":
      return isNonEmptyString(row.name_culture_id) && isUserRowId(row.name_culture_id) ? { roll_tables: [row.name_culture_id] } : {};
    case "spells":
    case "traps":
      return {};
    case "npcs": {
      const out: Record<string, string[]> = {};
      if (isNonEmptyString(row.location_id)) out.locations = [row.location_id];
      if (isNonEmptyString(row.linked_monster_id)) out.monsters = [row.linked_monster_id];
      if (isNonEmptyString(row.scriptorium_doc_id)) out.scriptorium_documents = [row.scriptorium_doc_id];
      return out;
    }
    case "factions":
      // A House's seat is the one reference column; every other relationship
      // a faction holds lives in a join table (npc/faction membership, faction
      // relations), which `joinRowReferencedIds` covers instead.
      // The culture it pins is the other: a roll table of the account's, when the pin is a uuid.
      return {
        ...(isNonEmptyString(row.seat_location_id) ? { locations: [row.seat_location_id] } : {}),
        ...(isNonEmptyString(row.name_culture_id) && isUserRowId(row.name_culture_id) ? { roll_tables: [row.name_culture_id] } : {}),
      };
  }
}

/** The spell rows a species' trait rows give, to look up: only a row of the account's own can be out of the target's sight. */
export function traitReferencedIds(traitRows: readonly Record<string, unknown>[]): Record<string, string[]> {
  const ids = [...new Set(traitRows.flatMap(traitSpellIds).filter(isUserRowId))];
  return ids.length ? { spells: ids } : {};
}

/**
 * Shared-library ids the trait rows point at, keyed by the library table that holds them. Deliberately separate from
 * `traitReferencedIds`, because a library row is a different kind of thing: it belongs to no campaign, so it can never
 * dangle and is never dropped.
 *
 * It can still fail to resolve, though. A campaign sees a library source only once the DM has enabled it
 * (`campaign_enabled_sources`), so a species copied into a campaign that has not enabled, say, Kobold Press arrives
 * granting a spell that campaign cannot look up. #598's acceptance criteria call for that to be *reported, not
 * silently broken* — and reporting is the right verb rather than dropping, because the fix is one toggle in the target
 * campaign's settings and silently losing the grant would be the worse outcome.
 */
export function libraryReferencedIds(
  traitRows: readonly Record<string, unknown>[],
  sourceRows: readonly Record<string, unknown>[] = [],
): Record<string, string[]> {
  const spells = [...new Set(traitRows.flatMap(traitSpellIds).filter((id) => !isUserRowId(id)))];
  // A book's roll table named inside an entry (#1449): the token stays, and reads as missing until the book is on.
  const tables = sourceRows
    .flatMap((row) => unknownArray(row.entries))
    .flatMap((entry) => {
      const label = entry && typeof entry === "object" ? (entry as Record<string, unknown>).label : null;
      return isNonEmptyString(label) ? tableRefsOf(label).filter((id) => !isUserRowId(id)) : [];
    });
  return {
    ...(spells.length ? { library_spells: spells } : {}),
    ...(tables.length ? { library_roll_tables: [...new Set(tables)] } : {}),
  };
}

/** The rich-text columns of each copyable table that the secret-id trigger stamps (migration 20261012233859). */
const SECRET_TEXT_COLUMNS: Partial<Record<BulkScopeTable, readonly string[]>> = {
  items: ["description", "mundane_description", "curse_description", "content"],
  puzzle_rooms: ["description", "read_aloud"],
  factions: ["description"],
};

// ── A species' own trait rows ────────────────────────────────────────────────

/** Every feature id a species row lists, on the species and on its subraces. */
export function speciesTraitIds(row: Record<string, unknown>): string[] {
  const ids = new Set<string>();
  const collect = (map: unknown) => {
    if (!map || typeof map !== "object") return;
    for (const level of Object.values(map as Record<string, unknown>)) for (const id of stringArray(level)) ids.add(id);
  };
  collect(row.features);
  for (const subrace of unknownArray(row.subraces)) {
    if (subrace && typeof subrace === "object") collect((subrace as Record<string, unknown>).features);
  }
  return [...ids];
}

/**
 * A copied species gets trait rows of its own. Its `features` map names `class_features` rows by id; copied as it stands the
 * copy would list the source's rows, and deleting either species deletes the rows the other lists. Each row the account
 * owns is copied under a new id into the target campaign and the species' maps (its subraces' too) are remapped to the
 * copies; an official row (no owner) is shared by every species and keeps its id.
 */
export function copySpeciesTraits(
  payload: Record<string, unknown>,
  traitRows: readonly Record<string, unknown>[],
  targetCampaignId: string | null,
  userId: string,
  referenced: ReadonlyMap<string, ReferencedRow>,
): { payload: Record<string, unknown>; rows: Record<string, unknown>[]; dropped: DroppedReference[] } {
  const droppedNames: string[] = [];
  const wanted = new Set(speciesTraitIds(payload));
  const minted = new Map<string, string>();
  const rows: Record<string, unknown>[] = [];
  for (const source of traitRows) {
    if (!isNonEmptyString(source.id) || !wanted.has(source.id) || !isNonEmptyString(source.user_id)) continue;
    const id = crypto.randomUUID();
    minted.set(source.id, id);
    const row: Record<string, unknown> = { ...source, id, campaign_id: targetCampaignId, user_id: userId };
    delete row.created_at;
    delete row.updated_at;
    delete row.source_document_key;
    delete row.source_record_key;
    delete row.source_revision;
    if ("mechanics" in source) row.mechanics = withVisibleSpells(source.mechanics, targetCampaignId, referenced, droppedNames);
    rows.push(row);
  }
  const remap = (map: unknown) =>
    map && typeof map === "object"
      ? Object.fromEntries(
          Object.entries(map as Record<string, unknown>).map(([level, ids]) => [
            level,
            stringArray(ids).map((id) => minted.get(id) ?? id),
          ]),
        )
      : map;
  const next: Record<string, unknown> = { ...payload, features: remap(payload.features) };
  if (Array.isArray(payload.subraces)) {
    next.subraces = payload.subraces.map((sub) =>
      sub && typeof sub === "object" ? { ...sub, features: remap((sub as Record<string, unknown>).features) } : sub,
    );
  }
  const dropped: DroppedReference[] = droppedNames.length
    ? [{ label: "Granted spells", names: droppedNames, removedEntries: true, entryNoun: { singular: "granted spell", plural: "granted spells" } }]
    : [];
  return { payload: next, rows, dropped };
}

/**
 * The mechanics with the spells the target campaign cannot see taken out of `grants.spells`. An entry that loses its spell
 * is removed, never blanked: it names nothing without one. A library slug travels unchanged (see `libraryReferencedIds`).
 */
function withVisibleSpells(
  mechanics: unknown,
  targetCampaignId: string | null,
  referenced: ReadonlyMap<string, ReferencedRow>,
  droppedNames: string[],
): unknown {
  const grants = (mechanics as { grants?: { spells?: unknown } } | null | undefined)?.grants;
  if (!mechanics || typeof mechanics !== "object" || !grants || !Array.isArray(grants.spells)) return mechanics;
  const kept = grants.spells.filter((entry) => {
    const id = entry && typeof entry === "object" ? (entry as { spell_id?: unknown }).spell_id : undefined;
    if (!isNonEmptyString(id) || !isUserRowId(id) || isVisible(id, targetCampaignId, referenced)) return true;
    droppedNames.push(referenceName(id, referenced));
    return false;
  });
  const { spells: _spells, ...rest } = grants;
  return { ...mechanics, grants: kept.length ? { ...rest, spells: kept } : rest };
}

/**
 * Ids for the copies of the roll tables that another table of the same batch rolls on, so the copy's token
 * names the copy and not the original (rule 1 of "Copying a batch").
 */
export function rollTableCopyIds(rows: readonly Record<string, unknown>[]): Map<string, string> {
  const named = new Set(
    rows.flatMap((row) =>
      unknownArray(row.entries).flatMap((entry) => {
        const label = entry && typeof entry === "object" ? (entry as Record<string, unknown>).label : undefined;
        return isNonEmptyString(label) ? tableRefsOf(label) : [];
      }),
    ),
  );
  return new Map(rows.flatMap((row) => (isNonEmptyString(row.id) && named.has(row.id) ? [[row.id, crypto.randomUUID()]] : [])));
}

// ── buildCopyPlan ────────────────────────────────────────────────────────────

export function buildCopyPlan(
  table: BulkScopeTable,
  row: Record<string, unknown>,
  targetCampaignId: string | null,
  userId: string,
  referenced: ReadonlyMap<string, ReferencedRow>,
  /**
   * source row id → minted copy id, from `buildCopySetPlan`. Only a batch copy
   * supplies this — the eight original tables never do, so `delete payload.id`
   * below still runs for them exactly as it always has and Postgres still
   * mints their id. When present, it means this row's copy id was already
   * decided before planning started, because something else in the same batch
   * (a join row, another row's own reference) needs to be able to name it.
   */
  idMap?: ReadonlyMap<string, string>,
): CopyPlan {
  const dropped: DroppedReference[] = [];
  // Image columns (image_url, mundane_image_url, focal points, …) are carried
  // through unchanged by this spread: both campaigns belong to the same
  // account, so the copy references the same storage object rather than
  // duplicating the file, and nothing is ever written under the `srd/` prefix.
  // This is only sound while both campaigns share an owner — if campaigns ever
  // become shareable across accounts, a copy would have to duplicate the
  // object, because the original owner deleting it would break the copy.
  const payload: Record<string, unknown> = { ...row };

  // A copy is a new row — never the source's identity or timestamps. Its id is
  // usually Postgres's to mint (delete and let the insert assign one); a batch
  // copy is the exception, because a same-batch reference has to be able to
  // name this row's copy before the insert has even run — see `idMap` above.
  const sourceId = row.id;
  const mintedId = idMap && isNonEmptyString(sourceId) ? idMap.get(sourceId) : undefined;
  if (mintedId) payload.id = mintedId;
  else delete payload.id;
  delete payload.created_at;
  delete payload.updated_at;

  // A copied [secret] block must not share its original's id: an NPC memory
  // that disclosed the original would otherwise read as disclosing the copy.
  for (const column of SECRET_TEXT_COLUMNS[table] ?? []) {
    if (column in payload) payload[column] = reMintSecretIds(payload[column]);
  }

  if (SOURCE_IDENTITY_TABLES.has(table)) {
    delete payload.source_document_key;
    delete payload.source_record_key;
    delete payload.source_revision;
  }

  payload.campaign_id = targetCampaignId;
  // The copying account owns its copy, not the source row's owner — a co-DM
  // copying the campaign owner's row must end up owning the copy, and RLS
  // requires auth.uid() = user_id on insert.
  payload.user_id = userId;

  switch (table) {
    case "items": {
      // The spells an item casts are in its rules (#1403); one the target campaign cannot read is dropped from the list.
      const { kept, droppedNames } = filterArrayRef(itemSpellIds(row.mechanics), targetCampaignId, referenced);
      const mechanics = parseItemMechanics(row.mechanics).value;
      if (mechanics.spells) payload.mechanics = { ...mechanics, spells: mechanics.spells.filter((s) => kept.includes(s.spell_id)) };
      if (droppedNames.length) {
        dropped.push({
          label: "Linked spells",
          names: droppedNames,
          removedEntries: false,
          entryNoun: { singular: "linked spell", plural: "linked spells" },
        });
      }
      break;
    }
    case "monsters": {
      clearScalarRef(payload, "lair_location_id", targetCampaignId, referenced, "Lair location", dropped);
      break;
    }
    case "species":
      // Its spells are on its trait rows, planned with them (`copySpeciesTraits`).
      carryNameCulture(payload, idMap, targetCampaignId, referenced, dropped);
      break;
    case "puzzle_rooms": {
      clearScalarRef(payload, "location_id", targetCampaignId, referenced, "Location", dropped);
      clearScalarRef(payload, "dungeon_feature_id", targetCampaignId, referenced, "Dungeon feature", dropped);
      // Categorical, not a dangling-reference case: the audience names the
      // SOURCE campaign's party (or its members), who are not members of the
      // target campaign at all — there is nothing here for the DM to be told
      // they lost, so it is cleared to `nobody` silently and never appears
      // in `dropped`.
      Object.assign(payload, nobodyAudience());
      break;
    }
    case "loot_tables": {
      const { kept, droppedNames } = filterArrayRef(stringArray(row.monster_ids), targetCampaignId, referenced);
      payload.monster_ids = kept;
      if (droppedNames.length) {
        dropped.push({
          label: "Linked monsters",
          names: droppedNames,
          removedEntries: false,
          entryNoun: { singular: "linked monster", plural: "linked monsters" },
        });
      }

      const entries = unknownArray(row.entries).map((e) =>
        e && typeof e === "object" ? (e as Record<string, unknown>) : e,
      );
      const removedItemNames: string[] = [];
      const nextEntries = entries.filter((entry) => {
        if (!entry || typeof entry !== "object") return true;
        const rec = entry as Record<string, unknown>;
        if ((rec.type ?? "item") !== "item") return true;
        const itemId = isNonEmptyString(rec.item_id) ? entryIdOf(rec.item_id) : rec.item_id;
        if (!isNonEmptyString(itemId)) return true; // already invalid — not this planner's problem
        if (isVisible(itemId, targetCampaignId, referenced)) return true;
        // validateEntries (src/types/lootTable.types.ts:139) rejects an item
        // entry with no item_id, so clearing the field the way a scalar FK does
        // would just move the save-time rejection here. The entry is removed
        // outright instead — the one bespoke case in this planner.
        removedItemNames.push(referenceName(itemId, referenced));
        return false;
      });
      payload.entries = nextEntries;
      if (removedItemNames.length) {
        dropped.push({
          label: "Loot entries",
          names: removedItemNames,
          removedEntries: true,
          entryNoun: { singular: "loot entry", plural: "loot entries" },
        });
      }
      break;
    }
    case "roll_tables": {
      // Sharing is a choice about the players at one table; the copy starts unshared.
      payload.players_can_roll = false;
      const encounterNames: string[] = [];
      const tableNames: string[] = [];
      const thingNames: string[] = [];
      const nextEntries = unknownArray(row.entries).map((entry) => {
        if (!entry || typeof entry !== "object") return entry;
        let rec = entry as Record<string, unknown>;
        // A RollTableEntry's `label` reads on its own without its links
        // (rollTable.types.ts) — only a link is cleared, the entry stays.
        const encId = rec.encounter_id;
        if (isNonEmptyString(encId) && !isVisible(encId, targetCampaignId, referenced)) {
          encounterNames.push(referenceName(encId, referenced));
          rec = { ...rec, encounter_id: null };
        }
        if (isNonEmptyString(rec.label) && tableRefsOf(rec.label).length) {
          const label = mapTableTokens(rec.label, (id) => {
            // A table copied in the same batch is rolled on as its copy.
            const copied = idMap?.get(id);
            if (copied) return tableToken(copied);
            if (!isUserRowId(id) || isVisible(id, targetCampaignId, referenced)) return tableToken(id);
            tableNames.push(referenceName(id, referenced));
            // The token becomes the table's name in plain words, so the line still says what was meant.
            return referenced.get(id)?.name ?? "(missing table)";
          });
          rec = { ...rec, label };
        }
        const thing = entryThing(rec);
        if (thing && !isVisible(thing.id, targetCampaignId, referenced)) {
          thingNames.push(referenceName(thing.id, referenced));
          rec = { ...rec, ref: null };
        }
        return rec;
      });
      payload.entries = nextEntries;
      const report = (label: string, singular: string, names: string[]) => {
        if (names.length) dropped.push({ label, names, removedEntries: false, entryNoun: { singular, plural: `${singular}s` } });
      };
      report("Linked encounters", "linked encounter", encounterNames);
      report("Linked tables", "linked table", tableNames);
      report("Linked creatures and things", "linked creature or thing", thingNames);
      break;
    }
    case "spells":
    case "traps":
      break; // no cross-entity references
    case "npcs": {
      clearScalarRef(payload, "location_id", targetCampaignId, referenced, "Location", dropped);
      clearScalarRef(payload, "linked_monster_id", targetCampaignId, referenced, "Linked monster", dropped);
      clearScalarRef(payload, "scriptorium_doc_id", targetCampaignId, referenced, "Linked document", dropped);
      // Categorical, not a dangling-reference case — same reasoning as
      // puzzle_rooms above: the audience names the SOURCE campaign's party (or
      // its members), which is not the target campaign's, so it is cleared to
      // `nobody` silently and never appears in `dropped`. is_revealed
      // follows it in lockstep: it is the disguise-reveal flag that sits with
      // disguise_name/disguise_portrait_url (npc.types.ts:222-225), and no
      // player in the target campaign has ever met this NPC to have had the
      // disguise revealed to them. player_visible_fields is left alone — it
      // is the DM's authored choice of *which* fields a reveal would show,
      // not an audience, so it travels with the copy.
      Object.assign(payload, nobodyAudience());
      payload.is_revealed = false;
      break;
    }
    case "factions":
      // The seat names a place, kept only when the target campaign can see it
      // (the same-campaign trigger would refuse it otherwise). Memberships live
      // in join tables, not here. See `buildJoinRowPayload`.
      clearScalarRef(payload, "seat_location_id", targetCampaignId, referenced, "Seat", dropped);
      carryNameCulture(payload, idMap, targetCampaignId, referenced, dropped);
      // The audience is still cleared to `nobody`, though, for the same
      // categorical reason as npcs and puzzle_rooms above: it names the SOURCE
      // campaign's party. Factions have no is_shared/is_revealed sibling to
      // follow it.
      Object.assign(payload, nobodyAudience());
      break;
    default: {
      // Compile-time guard: if BulkScopeTable ever gains a member without a
      // matching case above, this line stops typechecking. The switch has no
      // runtime effect here — every branch above already `break`s into the
      // shared `return` — this default exists purely for the assignment below.
      const exhaustive: never = table;
      void exhaustive;
    }
  }

  return { payload, dropped };
}

// ── Batch copying (#885) ────────────────────────────────────────────────────
// See the module docstring's "Copying a batch" section for the three-rule
// summary this whole section implements.

/**
 * The join tables a batch of NPCs/factions may carry membership or
 * relationship rows from. Deliberately not a `BulkScopeTable` member — nothing
 * ever selects a join row directly to copy; it only ever rides along with the
 * entity rows its columns name.
 */

/** A world link's end kinds (`LinkKind`), each with the column that holds that kind's id on a given side. */
// Canon entries are not here on purpose: this path copies none, so a link with a canon end is left out like a PC's.
const WORLD_LINK_KINDS = ["npc", "party_member", "faction", "location", "deity", "item"] as const;
type WorldLinkKindName = (typeof WORLD_LINK_KINDS)[number];

/** Table that holds each link-end kind, as `joinRowReferencedIds` keys it. A party member is not looked up:
 *  this path copies none, so a link with a PC end is left out and named "a player character". */
const WORLD_LINK_END_TABLE: Record<Exclude<WorldLinkKindName, "party_member">, string> = {
  npc: "npcs",
  faction: "factions",
  location: "locations",
  deity: "deities",
  item: "items",
};

interface WorldLinkEnd {
  kind: WorldLinkKindName;
  id: string;
}

function isWorldLinkKind(value: unknown): value is WorldLinkKindName {
  return WORLD_LINK_KINDS.some((k) => k === value);
}

/** One side of a `world_links` row: its kind and the id in whichever `<side>_<kind>_id` column is set. */
function worldLinkEnd(row: Record<string, unknown>, side: "from" | "to"): WorldLinkEnd | null {
  const kind = row[`${side}_kind`];
  if (!isWorldLinkKind(kind)) return null;
  const id = row[`${side}_${kind}_id`];
  return isNonEmptyString(id) ? { kind, id } : null;
}

/**
 * Which join tables a batch containing this entity table might carry rows
 * from, and which column(s) to filter on: `.in(column, sourceIds)` for each
 * of `matchColumns`, where `sourceIds` are the batch's own rows for `entity`.
 * `world_links` lists two match columns because a source id on either end of a
 * link still names a link this batch's copies may need to carry (the planner
 * keeps only those whose other end is in the batch too). The composable
 * de-duplicates rows fetched twice — a link between two copied rows is reachable
 * from both ends, and `faction_npcs` from both sides.
 */
export const JOIN_TABLES_FOR_ENTITY: Record<"npcs" | "factions", { table: CopyJoinTable; matchColumns: string[] }[]> =
  {
    npcs: [
      { table: "world_links", matchColumns: ["from_npc_id", "to_npc_id"] },
      // Kin carries NPC-to-NPC links only: this path copies no party members, so a link with a PC end is
      // reported as left out (a PC's family stays in the campaign the PC belongs to).
      { table: "kin_links", matchColumns: ["from_npc_id", "to_npc_id"] },
      { table: "npc_inventory", matchColumns: ["npc_id"] },
      { table: "faction_npcs", matchColumns: ["npc_id"] },
    ],
    factions: [
      { table: "faction_npcs", matchColumns: ["faction_id"] },
      { table: "world_links", matchColumns: ["from_faction_id", "to_faction_id"] },
    ],
  };

/**
 * Which ids a join row points at, keyed by the table that holds them — the
 * same convention `referencedIds` follows, so the caller can batch one `.in()`
 * lookup per table across a whole batch's join rows. Unlike `referencedIds`,
 * a key here can itself be `"npcs"`/`"factions"`: a join row's entity columns
 * may name a row *outside* this batch (a faction membership for an NPC the DM
 * didn't select to copy), and that row still needs a `ReferencedRow` behind it
 * for the visibility rule (rule 2) to resolve.
 *
 * `library_item_id` (`npc_inventory`) is deliberately absent
 * — shared content, never dangles, never looked up, same as
 * `libraryReferencedIds` above.
 */
export function joinRowReferencedIds(table: CopyJoinTable, row: Record<string, unknown>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const add = (key: string, id: unknown): void => {
    if (!isNonEmptyString(id)) return;
    out[key] = out[key] ? [...out[key], id] : [id];
  };
  switch (table) {
    case "world_links": {
      // Looked up only to name a link that is left out; a party member is never looked up.
      for (const side of ["from", "to"] as const) {
        const end = worldLinkEnd(row, side);
        if (end && end.kind !== "party_member") add(WORLD_LINK_END_TABLE[end.kind], end.id);
      }
      return out;
    }
    case "kin_links":
      add("npcs", row.from_npc_id);
      add("npcs", row.to_npc_id);
      return out;
    case "npc_inventory":
      add("npcs", row.npc_id);
      add("items", row.item_id);
      return out;
    case "faction_npcs":
      add("factions", row.faction_id);
      add("npcs", row.npc_id);
      return out;
  }
}

/** Rule 1 then rule 2 for one id a join row's column names: the batch's own
 *  mint if the id is in this batch, otherwise the existing visibility rule.
 *  `null` means neither resolved it. */
function resolveEndpoint(
  id: unknown,
  idMap: ReadonlyMap<string, string>,
  targetCampaignId: string | null,
  referenced: ReadonlyMap<string, ReferencedRow>,
): string | null {
  if (!isNonEmptyString(id)) return null;
  const minted = idMap.get(id);
  if (minted) return minted;
  return isVisible(id, targetCampaignId, referenced) ? id : null;
}

/** One join row's copy, plus whatever it has to report. `dropped` can carry a
 *  report even when `payload` is non-null — `npc_inventory`'s `item_id` is a
 *  field-level drop (rule 2: the row survives, the link is cleared), not a
 *  row-level one (rule 3: `payload` is `null`). */
interface JoinRowResult {
  payload: Record<string, unknown> | null;
  dropped: {
    label: string;
    name: string;
    entryNoun: { singular: string; plural: string };
    removedEntries: boolean;
    reason?: DroppedReference["reason"];
  }[];
}

/** "Brenna and Wren" for a kin link, falling back to "a player character" for a PC end (not looked up here). */
function kinLinkName(row: Record<string, unknown>, referenced: ReadonlyMap<string, ReferencedRow>): string {
  const end = (npcId: unknown): string => (isNonEmptyString(npcId) ? referenceName(npcId, referenced) : "a player character");
  return `${end(row.from_npc_id)} and ${end(row.to_npc_id)}`;
}

/** "Brenna and the Ashen Court" for a world link, "a player character" for a PC end (not looked up here). */
function worldLinkName(row: Record<string, unknown>, referenced: ReadonlyMap<string, ReferencedRow>): string {
  const name = (side: "from" | "to"): string => {
    const end = worldLinkEnd(row, side);
    return end && end.kind !== "party_member" ? referenceName(end.id, referenced) : "a player character";
  };
  return `${name("from")} and ${name("to")}`;
}

/**
 * The row-level drop `buildJoinRowPayload` returns for a `JOIN_TABLES_REQUIRING_CAMPAIGN`
 * table meeting a general-scope target ("All campaigns", `targetCampaignId`
 * null). This can never resolve no matter what either endpoint points at —
 * see the guard at the top of `buildJoinRowPayload` and this constant's own
 * docstring — so it is reported on its own terms rather than through
 * `dropRow`/`resolveRowIdentity`: the point for the DM to understand is "this
 * belongs to one campaign, and you're copying to all of them," never the
 * `23502` Postgres would have raised.
 */
function generalScopeDrop(
  table: "kin_links" | "npc_inventory" | "world_links",
  row: Record<string, unknown>,
  referenced: ReadonlyMap<string, ReferencedRow>,
): JoinRowResult {
  if (table === "kin_links") {
    return {
      payload: null,
      dropped: [
        {
          label: "Family links",
          name: kinLinkName(row, referenced),
          entryNoun: { singular: "family link", plural: "family links" },
          removedEntries: true,
          reason: "needs-campaign",
        },
      ],
    };
  }
  if (table === "npc_inventory") {
    // An inventory entry carries its own free-text name (see the module
    // docstring's "npc_inventory is the one join table..." paragraph) —
    // that name identifies the dropped row far better than anything we'd
    // look up by id.
    const name = isNonEmptyString(row.name) ? row.name : "an inventory item";
    return {
      payload: null,
      dropped: [
        {
          label: "NPC inventory",
          name,
          entryNoun: { singular: "inventory item", plural: "inventory items" },
          removedEntries: true,
          reason: "needs-campaign",
        },
      ],
    };
  }
  return {
    payload: null,
    dropped: [
      {
        label: "World links",
        name: worldLinkName(row, referenced),
        entryNoun: { singular: "world link", plural: "world links" },
        removedEntries: true,
        reason: "needs-campaign",
      },
    ],
  };
}

/**
 * Builds one join row's copy per the module docstring's "Copying a batch"
 * rules. `id`/`created_at`/`updated_at` are always Postgres's to mint —
 * nothing in a batch ever needs to name a join row's own id ahead of time
 * (only an *entity* row's id gets referenced by something else), so there is
 * no `idMap` entry for one and none is needed.
 */
function buildJoinRowPayload(
  table: CopyJoinTable,
  row: Record<string, unknown>,
  targetCampaignId: string | null,
  userId: string,
  idMap: ReadonlyMap<string, string>,
  referenced: ReadonlyMap<string, ReferencedRow>,
): JoinRowResult {
  // Rule 3, one level earlier than the endpoint checks below: a table in
  // JOIN_TABLES_REQUIRING_CAMPAIGN has its own campaign_id column NOT NULL
  // in the database, so a general-scope target has no campaign for it to
  // hold — the row cannot exist there, independent of whether npc_id/
  // faction_id/deity_id/item_id resolve. Caught here, before any payload is
  // built: the executor inserts entity rows before join rows, so letting
  // this reach Postgres would leave the already-committed entity copies
  // behind a raw not-null-violation on the join insert.
  if (targetCampaignId === null && JOIN_TABLES_REQUIRING_CAMPAIGN[table] !== undefined) {
    return generalScopeDrop(table as "kin_links" | "npc_inventory" | "world_links", row, referenced);
  }

  const payload: Record<string, unknown> = { ...row };
  delete payload.id;
  delete payload.created_at;
  delete payload.updated_at;
  payload.user_id = userId;

  const dropped: JoinRowResult["dropped"] = [];

  /** Rule 3: resolve every column that is part of the row's identity before
   *  deciding anything, so a row broken on both ends still gets both named —
   *  never short-circuiting on the first failure. This used to resolve each
   *  column through its own call and push a `dropped` entry per failure, so
   *  a row failing on two columns pushed two entries under the same label,
   *  and `removedEntriesMessage` counted both — one broken *row* rendered as
   *  "2 relationships were left out." This pushes once per row instead,
   *  joining however many names failed into that one entry, so the count
   *  `buildCopySetPlan`'s collector produces matches the number of rows
   *  actually lost. */
  function resolveRowIdentity(
    columns: readonly string[],
  ): { ok: true; resolved: Record<string, string> } | { ok: false; failedNames: string[] } {
    const resolved: Record<string, string> = {};
    const failedNames: string[] = [];
    for (const column of columns) {
      const sourceId = row[column];
      const r = resolveEndpoint(sourceId, idMap, targetCampaignId, referenced);
      if (r === null) failedNames.push(isNonEmptyString(sourceId) ? referenceName(sourceId, referenced) : "an incomplete row");
      else resolved[column] = r;
    }
    return failedNames.length ? { ok: false, failedNames } : { ok: true, resolved };
  }

  /** Rule 3 for a whole row: resolve its identity columns, and on failure push
   *  exactly one `dropped` entry naming every column that failed. */
  function dropRow(
    columns: readonly string[],
    label: string,
    entryNoun: { singular: string; plural: string },
  ): Record<string, string> | null {
    const result = resolveRowIdentity(columns);
    if (result.ok) return result.resolved;
    dropped.push({ label, name: result.failedNames.join(" and "), entryNoun, removedEntries: true });
    return null;
  }

  switch (table) {
    case "world_links": {
      // Both ends are identity and only the batch's own mint can satisfy them: a link to something that stayed
      // behind would span two campaigns, which the database refuses, so it is left out and named.
      const from = worldLinkEnd(row, "from");
      const to = worldLinkEnd(row, "to");
      const fromCopy = from ? idMap.get(from.id) : undefined;
      const toCopy = to ? idMap.get(to.id) : undefined;
      if (!from || !to || fromCopy === undefined || toCopy === undefined) {
        dropped.push({
          label: "World links",
          name: worldLinkName(row, referenced),
          entryNoun: { singular: "world link", plural: "world links" },
          removedEntries: true,
        });
        return { payload: null, dropped };
      }
      // from_id / to_id are generated; the rest of the row travels as it is.
      delete payload.from_id;
      delete payload.to_id;
      payload.campaign_id = targetCampaignId;
      payload[`from_${from.kind}_id`] = fromCopy;
      payload[`to_${to.kind}_id`] = toCopy;
      // It names the source campaign's party, which the copy does not have.
      Object.assign(payload, nobodyAudience());
      return { payload, dropped };
    }
    case "kin_links": {
      // A PC end has no copy on this path (party members are not copied), so the link cannot follow.
      if (!isNonEmptyString(row.from_npc_id) || !isNonEmptyString(row.to_npc_id)) {
        dropped.push({
          label: "Family links",
          name: kinLinkName(row, referenced),
          entryNoun: { singular: "family link", plural: "family links" },
          removedEntries: true,
        });
        return { payload: null, dropped };
      }
      const resolved = dropRow(["from_npc_id", "to_npc_id"], "Family links", {
        singular: "family link",
        plural: "family links",
      });
      if (!resolved) return { payload: null, dropped };
      payload.campaign_id = targetCampaignId;
      payload.from_npc_id = resolved.from_npc_id;
      payload.to_npc_id = resolved.to_npc_id;
      return { payload, dropped };
    }
    case "npc_inventory": {
      const resolved = dropRow(["npc_id"], "NPC inventory", {
        singular: "inventory item",
        plural: "inventory items",
      });
      if (!resolved) return { payload: null, dropped };
      payload.campaign_id = targetCampaignId;
      payload.npc_id = resolved.npc_id;
      // item_id is a scalar reference, not the row's second endpoint — an
      // inventory entry has its own name/quantity (unlike a
      // world link, which has no identity beyond its two ends), so a
      // dangling link clears the field (rule 2) rather than dropping the
      // entry. library_item_id and base_library_item_id (a base is a library
      // item too), shared content, always travel — the spread above already
      // carried them through untouched, and they are never looked up.
      const itemId = row.item_id;
      if (isNonEmptyString(itemId)) {
        const resolvedItem = resolveEndpoint(itemId, idMap, targetCampaignId, referenced);
        if (resolvedItem === null) {
          payload.item_id = null;
          // A base without an entry means nothing (the database clears it too); said here so the copy never sends the pair.
          payload.base_library_item_id = null;
          dropped.push({
            label: "Linked item",
            name: referenceName(itemId, referenced),
            entryNoun: { singular: "linked item", plural: "linked items" },
            removedEntries: false,
          });
        } else {
          payload.item_id = resolvedItem;
        }
      }
      return { payload, dropped };
    }
    case "faction_npcs": {
      const resolved = dropRow(["faction_id", "npc_id"], "Faction members", {
        singular: "member",
        plural: "members",
      });
      if (!resolved) return { payload: null, dropped };
      payload.faction_id = resolved.faction_id;
      payload.npc_id = resolved.npc_id;
      // Who is told of the membership is the source campaign's party; the copy starts unshared.
      Object.assign(payload, nobodyAudience());
      return { payload, dropped };
    }
  }
}

/**
 * Groups the report entries `buildCopyPlan`/`buildJoinRowPayload` produce
 * across a whole batch into one `DroppedReference` per label — the shape a
 * single row's `dropped` array already uses, so a batch's drop report renders
 * exactly like a single-row one.
 */
function makeDropCollector(): {
  add: (
    label: string,
    name: string,
    entryNoun: { singular: string; plural: string },
    removedEntries: boolean,
    reason?: DroppedReference["reason"],
  ) => void;
  finish: () => DroppedReference[];
} {
  // Keyed on label AND reason, not label alone: the same label can lose rows
  // for two different reasons in one batch (an inventory line dropped because
  // the general scope cannot hold it, another because its NPC was not copied),
  // and merging those would put one explanation on top of both.
  const byKey = new Map<string, DroppedReference>();
  return {
    add(label, name, entryNoun, removedEntries, reason) {
      const key = `${label}\u0000${reason ?? ""}`;
      const existing = byKey.get(key);
      if (existing) existing.names.push(name);
      else byKey.set(key, { label, names: [name], removedEntries, entryNoun, ...(reason ? { reason } : {}) });
    },
    finish: () => [...byKey.values()],
  };
}

/** One entity row to copy, alongside the table it belongs to — a batch can mix
 *  NPCs and factions in one call. */
export interface CopySetSourceRow {
  table: BulkScopeTable;
  row: Record<string, unknown>;
}

/** One join-table row riding along with the batch, per `JOIN_TABLES_FOR_ENTITY`. */
export interface CopySetJoinRow {
  table: CopyJoinTable;
  row: Record<string, unknown>;
}

export interface CopySetPlan {
  /** One entry per copied entity row, in `entities` order, tagged with the
   *  table it inserts into — a batch mixing NPCs and factions still needs to
   *  know which is which at insert time. */
  payloads: { table: BulkScopeTable; payload: Record<string, unknown> }[];
  /** Join-table rows, keyed by table, inserted after both endpoints exist.
   *  Only tables with at least one surviving row appear as keys. */
  linkPayloads: Partial<Record<CopyJoinTable, Record<string, unknown>[]>>;
  dropped: DroppedReference[];
  /** source row id → minted copy id. */
  idMap: ReadonlyMap<string, string>;
}

/**
 * The set-level entry point: plans a batch of entity copies plus the join
 * rows that connect them, per the module docstring's "Copying a batch"
 * section. Still pure — `entities` and `joinRows` are already-fetched rows,
 * `referenced` is an already-fetched lookup map built the same way a per-row
 * caller of `buildCopyPlan` already builds one, and nothing here talks to
 * Supabase.
 */
export function buildCopySetPlan(
  entities: readonly CopySetSourceRow[],
  joinRows: readonly CopySetJoinRow[],
  targetCampaignId: string | null,
  userId: string,
  referenced: ReadonlyMap<string, ReferencedRow>,
): CopySetPlan {
  // Mint every copy's id up front, before any payload is built — see the
  // `idMap` parameter comment on `buildCopyPlan` for why this has to happen
  // first: a join row (or another entity row's own reference, for a future
  // batch that has one) needs to be able to name a copy's id before that
  // copy has been inserted, which only minting ahead of time makes possible.
  const idMap = new Map<string, string>();
  for (const { row } of entities) {
    if (isNonEmptyString(row.id)) idMap.set(row.id, crypto.randomUUID());
  }

  const collector = makeDropCollector();

  const payloads = entities.map(({ table, row }) => {
    const { payload, dropped } = buildCopyPlan(table, row, targetCampaignId, userId, referenced, idMap);
    for (const d of dropped) for (const name of d.names) collector.add(d.label, name, d.entryNoun, d.removedEntries, d.reason);
    return { table, payload };
  });

  const linkPayloads: Partial<Record<CopyJoinTable, Record<string, unknown>[]>> = {};
  for (const { table, row } of joinRows) {
    const { payload, dropped } = buildJoinRowPayload(table, row, targetCampaignId, userId, idMap, referenced);
    if (payload) (linkPayloads[table] ??= []).push(payload);
    for (const d of dropped) collector.add(d.label, d.name, d.entryNoun, d.removedEntries, d.reason);
  }

  return { payloads, linkPayloads, dropped: collector.finish(), idMap };
}
