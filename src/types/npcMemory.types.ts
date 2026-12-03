import type { NpcMemoryKind, SecretEntityType } from "@edge-shared/npcMemories";
import type { AiProvenance } from "@/ai/provenance";
import type { Tables, TablesInsert } from "./database.generated.ts";

export { NPC_MEMORY_KINDS } from "@edge-shared/npcMemories";
export type { NpcMemoryKind, SecretEntityType } from "@edge-shared/npcMemories";

/**
 * A row of `npc_memories` (#1019): one thing an NPC and the party have told each other. `party_member_ids` are the
 * party members the memory is about; `audience` is who may read it in the player portal (#1292); the secret columns
 * name the [secret] block the memory discloses (#1053): all three set, or all null.
 *
 * What the columns mean beyond their type:
 * - `audience`: Who may read it in the player portal: nobody, the party, or the named members (#1292).
 * - `keystone`: Always sent to the character's call, however old (#1021); the DM may set or clear it.
 * - `covers_until` is only ever set on the summary row, which is not an `NpcMemory` (see `useNpcMemorySummary`).
 * - `secret_entity_type`: The [secret] block this line discloses (#1053): all three set, or all null.
 */
export type NpcMemory = Omit<Tables<"npc_memories">, "kind" | "ai_provenance" | "secret_entity_type"> & {
  kind: NpcMemoryKind;
  ai_provenance: AiProvenance | null;
  secret_entity_type: SecretEntityType | null;
};

/**
 * campaign_id and user_id are never sent: a trigger and a column default supply them. Left out, `audience` is
 * nobody (the column default); the three secret columns are all set or all omitted.
 */
export type NpcMemoryInsert = Omit<
  TablesInsert<"npc_memories">,
  "id" | "campaign_id" | "user_id" | "created_at" | "updated_at" | "kind" | "ai_provenance" | "secret_entity_type"
> & {
  kind: NpcMemoryKind;
  ai_provenance?: AiProvenance | null;
  secret_entity_type?: SecretEntityType | null;
};

/** A row of `list_campaign_secrets` (DM only): one [secret] block in the campaign's text. */
export interface CampaignSecret {
  entity_type: SecretEntityType;
  entity_id: string;
  entity_name: string;
  field: string;
  secret_id: string;
  excerpt: string;
}

export type NpcMemoryUpdate = Partial<
  Pick<
    NpcMemory,
    | "kind"
    | "body"
    | "session_id"
    | "party_member_ids"
    | "audience"
    | "audience_members"
    | "secret_entity_type"
    | "secret_entity_id"
    | "secret_id"
    | "keystone"
  >
>;

/** What a player may read of a memory shared with their character. */
export interface PlayerNpcMemory {
  id: string;
  npc_id: string;
  kind: NpcMemoryKind;
  body: string;
  session_id: string | null;
  created_at: string;
}
