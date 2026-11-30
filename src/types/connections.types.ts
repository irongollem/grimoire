import type { ConnectionKind, LinkKind, RecordHome } from "@edge-shared/worldLinkCatalogue.ts";
import type { AiProvenance } from "@/ai/provenance";
import type { Audience } from "@/types/audience.types";
import type { Tables } from "./database.generated.ts";

/**
 * A `world_links` row (#1084): one typed link between two things in a campaign. `note` is the DM's own, never shown
 * to a player; `told` is what someone who knows of the link reads. `from_id` and `to_id` are generated columns:
 * whichever `from_*_id` / `to_*_id` is set, so they are never null on a stored link.
 *
 * What the columns mean beyond their type:
 * - `audience`: Who the link is shown to.
 */
export type WorldLink = Omit<
  Tables<"world_links">,
  "from_kind" | "to_kind" | "ai_provenance" | "from_id" | "to_id"
> & {
  from_kind: LinkKind;
  to_kind: LinkKind;
  ai_provenance: AiProvenance | null;
  from_id: string;
  to_id: string;
};

/** Where a connection row came from: a link, or the record home that holds it. */
export type ConnectionSource = "link" | RecordHome;

/**
 * One row of `get_connections`: a tie of the thing on screen, read from its own
 * side. `outward` is true when the thing is the tie's `from` end, so the word is
 * the catalogue's `forward`; otherwise it is `reverse`.
 */
export interface Connection {
  source: ConnectionSource;
  /** The link id, or the id of the record row (the NPC whose home it is, the membership row, …). */
  row_id: string;
  type: string;
  outward: boolean;
  other_kind: ConnectionKind;
  other_id: string;
  other_name: string;
  other_image: string | null;
  /** Links only. */
  note: string | null;
  told: string | null;
  /** Who the tie is shown to; null on a tie that is not a link or a membership, and for a player. */
  audience: Audience | null;
  audience_members: string[] | null;
  ai_provenance: Record<string, unknown> | null;
  /** Memberships only. */
  role: string | null;
  /** A membership's status, or a quest's. */
  status: string | null;
}

/** One end of a tie, as the client names it. */
export interface WorldRef {
  kind: LinkKind;
  id: string;
}
