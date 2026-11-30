import type { NpcMemoryKind, SecretEntityType } from "@edge-shared/npcMemories";
import type { AiProvenance } from "@/ai/provenance";
import type { Audience } from "@/types/audience.types";

export { NPC_MEMORY_KINDS } from "@edge-shared/npcMemories";
export type { NpcMemoryKind, SecretEntityType } from "@edge-shared/npcMemories";

/** A row of `npc_memories` (#1019): one thing an NPC and the party have told each other. */
export interface NpcMemory {
  id: string;
  campaign_id: string;
  npc_id: string;
  user_id: string | null;
  session_id: string | null;
  kind: NpcMemoryKind;
  body: string;
  /** Party members the memory is about. */
  party_member_ids: string[];
  /** Who may read it in the player portal: nobody, the party, or the named members (#1292). */
  audience: Audience;
  audience_members: string[];
  ai_provenance: AiProvenance | null;
  /** The [secret] block this line discloses (#1053): all three set, or all null. */
  secret_entity_type: SecretEntityType | null;
  secret_entity_id: string | null;
  secret_id: string | null;
  created_at: string;
  updated_at: string;
}

/** campaign_id and user_id are never sent: a trigger and a column default supply them. */
export type NpcMemoryInsert = {
  npc_id: string;
  kind: NpcMemoryKind;
  body: string;
  session_id: string | null;
  party_member_ids: string[];
  /** Left out, a memory is shared with nobody (the column default). */
  audience?: Audience;
  audience_members?: string[];
  ai_provenance?: AiProvenance | null;
  /** The [secret] block the line discloses (#1053): all three set, or all omitted. */
  secret_entity_type?: SecretEntityType | null;
  secret_entity_id?: string | null;
  secret_id?: string | null;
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
