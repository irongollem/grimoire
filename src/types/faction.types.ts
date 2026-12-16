import type { AiProvenance } from "@/ai/provenance";
import type { HouseDescent } from "@/types/kinship.types";
import type { Tables, TablesInsert } from "./database.generated.ts";

export const FACTION_TYPES = [
  "Guild",
  "Government",
  "Religion",
  "Criminal",
  "Military",
  "Merchant",
  "Secret Society",
  "Cult",
  "Order",
  "Tribe",
  // A noble or ruling family (#1083): a crest, a seat, a lineage and a line of succession.
  "House",
  "Other",
] as const;

export const FACTION_ALIGNMENTS = [
  "Lawful Good",
  "Neutral Good",
  "Chaotic Good",
  "Lawful Neutral",
  "True Neutral",
  "Chaotic Neutral",
  "Lawful Evil",
  "Neutral Evil",
  "Chaotic Evil",
] as const;

export const NPC_FACTION_ROLES = [
  "Leader",
  "Head of house",
  "Officer",
  "Enforcer",
  "Member",
  "Initiate",
  "Envoy",
  "Patron",
  "Associate",
  "Supplier",
  "Sympathiser",
  "Supplicant",
  "Agent",
  "Informant",
  // Hidden ties (the AI relationship suggester reaches for these): known to one side only, or to neither.
  "Secret member",
  "Infiltrator",
  "Unwitting pawn",
  // Not a member at all: someone the faction counts as an open enemy.
  "Adversary",
  "Unknown",
] as const;

/** The roles that name a faction's head; one holder at a time. */
export const HEAD_ROLES: readonly string[] = ["Leader", "Head of house"];

export const NPC_FACTION_STATUSES = [
  "Active",
  "Retired",
  "Defected",
  "Expelled",
  "Deceased",
] as const;
export type NpcFactionStatus = (typeof NPC_FACTION_STATUSES)[number];

export const NPC_FACTION_STATUS_COLORS: Record<NpcFactionStatus, string> = {
  Active: "#22c55e",
  Retired: "#94a3b8",
  Defected: "#f97316",
  Expelled: "#ef4444",
  Deceased: "#6b7280",
};

/**
 * A `factions` row. Notes on the columns that mean more than their type:
 * - `setting_source` is the key that seeded the row via Populate Setting; null when the user made it. Content we ship
 *   does not count against free-tier quotas (see `check_quota` and `lib/settingContent`).
 * - `party_standing` (#1011) is the party's standing with the faction, on the same ladder as an NPC's `relationship`:
 *   `unknown` until the DM or a `shift_faction_standing` rule sets it. Players see it.
 * - `descent` (#1083) is a House's descent rule; null on every other type. `succession_note` is its succession custom
 *   in the DM's words (shown on the house page and read by the AI, never enforced); `seat_location_id` is the place it
 *   rules from (a player reads it only when they can already see the place).
 */
export type Faction = Omit<Tables<"factions">, "ai_provenance" | "descent" | "name_culture_id"> & {
  /** The name culture this faction pins (#1449): a campaign roll table's uuid or a library table's id. */
  name_culture_id?: string | null;
  ai_provenance: AiProvenance | null;
  descent: HouseDescent | null;
};

/**
 * Matches the `<Entity>Insert` convention every other content type follows
 * (`MonsterInsert`, `NpcInsert`, `ItemInsert`, …): the row minus the columns the
 * database fills in.
 *
 * Note that `useCreateFaction` (useFactions.ts) deliberately takes a *narrower*
 * payload that also omits `campaign_id`, because that mutation injects the
 * active campaign itself. That is a different type for a different job, not a
 * duplicate of this one — a caller that already knows which campaign a faction
 * belongs to (the document importer, which stamps every imported row with the
 * campaign it was imported into) needs the field present.
 */
export type FactionInsert = Omit<
  TablesInsert<"factions">,
  "id" | "user_id" | "created_at" | "updated_at" | "ai_provenance" | "descent" | "demo_source"
> & {
  ai_provenance?: AiProvenance | null;
  descent?: HouseDescent | null;
};

/** A `faction_npcs` row. `succession_rank` is the place in a House's line of succession (#1083): 1 is the heir; null is not in the line. `audience` is who the membership is shown to; a character in the faction reads it regardless. */
export type FactionNpc = Tables<"faction_npcs">;

/** A `faction_party_members` row; `audience` is who the membership is shown to (the character in it reads it regardless). */
export type FactionPartyMember = Tables<"faction_party_members">;

/**
 * An `entity_notes` row. `written_as_dm` is a DM note: written privately as a DM of its campaign (#590), stamped by
 * the server for campaign notes and never changed, so a seat that rotates between DM and player keeps its two kinds
 * of note apart.
 */
export type EntityNote = Tables<"entity_notes">;
