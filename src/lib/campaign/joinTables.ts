// The join tables that travel with an entity between campaigns. A module of its own so a list that only asks which of them
// need a campaign (bulk re-scoping) does not load the whole copy engine with its first paint.

export type CopyJoinTable = "world_links" | "kin_links" | "npc_inventory" | "faction_npcs";

/**
 * Join tables whose own `campaign_id` is **NOT NULL** in the database, keyed to
 * the column naming the entity they hang off.
 *
 * This is not bookkeeping — it is a rule about what these rows can be. A row
 * here is scoped to one campaign by construction, so it cannot follow its owner
 * into the general scope ("available in all campaigns", `campaign_id null`):
 * there is no such thing as an inventory line belonging to every campaign at
 * once. Writing the null anyway is what the database refuses.
 *
 * Both paths that move an entity between scopes have to consult this:
 *
 *  - **copy** (`buildJoinRowPayload`) drops such a row when the target is
 *    general, and names it, rather than planning an insert Postgres will
 *    reject *after* the entity rows have already committed — which would
 *    leave a half-copied record behind a raw constraint error.
 *  - **move** (`bulkUpdateCampaignScope`) carries these rows along with their
 *    owner, and the general target is not offered for an entity that has any.
 *
 * The other join table, `faction_npcs`, carries no `campaign_id` at all — it
 * is scoped transitively through the faction.
 */
export const JOIN_TABLES_REQUIRING_CAMPAIGN: Readonly<Partial<Record<CopyJoinTable, string>>> = {
  // Family trees (#1083): a link is campaign_id NOT NULL.
  kin_links: "from_npc_id",
  // World links (#1084): campaign_id NOT NULL too. Two ends hang a link off an entity; the from end names it here.
  world_links: "from_id",
  npc_inventory: "npc_id",
};
