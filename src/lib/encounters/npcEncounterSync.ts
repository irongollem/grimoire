import { NPC_DEFAULT_REVEAL_FIELDS } from "@/lib/npcDisplay";
import { wholePartyAudience } from "@/lib/reveal";
import type { Npc, NpcUpdate } from "@/types/npc.types";

/** Only the NPC-record fields the sync reads/widens. `Npc` satisfies this
 *  structurally, so call sites pass the real record unchanged. */
type NpcRecord = Pick<Npc, "id" | "name" | "status" | "audience" | "player_visible_fields">;

/** An NPC combatant's current standing in the fight, as the runner watches it. */
export interface NpcSyncState {
  /** The party has seen this NPC — its token is at `reveal_state "revealed"`. */
  seen: boolean;
  /** This NPC's token has dropped to 0 HP. */
  died: boolean;
}

/**
 * Build the `NpcUpdate` to persist for a roster NPC given its current state, or
 * `null` when nothing would change. Called **live** by the runner as tokens are
 * revealed or fall — not at encounter conclusion.
 *
 * Two independent rules:
 * - **Death is a world fact** — `died` writes `status: "dead"` whether or not the
 *   party saw it. A hidden NPC that dies is recorded dead but never disclosed.
 * - **Reveal requires being seen** — only a `seen` NPC (token at `reveal_state
 *   "revealed"`) is shown to the whole party (`audience: "party"`, which a
 *   partial share only ever widens into, never narrows, and which a character who
 *   joins later is in too) with `player_visible_fields` gaining `name`/`portrait`, plus `status` when the NPC
 *   is dead so the death shows.
 *
 * Idempotent: an NPC already dead + already fully revealed yields `null`, so
 * re-firing (or a manual pre-reveal by the DM) is a no-op. Reveal only applies
 * when there is a party to reveal to.
 */
export function buildNpcSyncUpdate(
  npc: NpcRecord,
  partyMemberIds: readonly string[],
  state: NpcSyncState,
): NpcUpdate | null {
  const update: NpcUpdate = {};

  if (state.died && npc.status !== "dead") update.status = "dead";
  const isDead = state.died || npc.status === "dead";

  // Reveal only NPCs the party has actually seen.
  if (state.seen && partyMemberIds.length > 0) {
    const fields = new Set(npc.player_visible_fields ?? []);
    const fieldsBefore = fields.size;
    for (const f of NPC_DEFAULT_REVEAL_FIELDS) fields.add(f);
    // A dead NPC's death only shows if `status` is among the shared fields.
    if (isDead) fields.add("status");

    if (npc.audience !== "party") Object.assign(update, wholePartyAudience());
    if (fields.size !== fieldsBefore) update.player_visible_fields = [...fields];
  }

  return Object.keys(update).length > 0 ? update : null;
}
