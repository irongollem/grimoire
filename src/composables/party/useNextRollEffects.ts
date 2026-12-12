import { supabase } from "@/lib/supabase";

/**
 * Claims a DM's "next roll" rulings for the roll that is about to take them (#1437 t11). The server removes the named entries
 * under a row lock and returns the ids it actually removed, so two rolls (two tabs, a double click) can never both take one:
 * an id missing from the answer was claimed by someone else.
 *
 * A plain function, not a hook: `promptRoll` runs from places with no component around it, and there is no query client to
 * hold here. The party reads need no invalidation from us: the change rings `party_members` through the campaign doorbell and
 * every tab, this one included, refetches from that.
 */
export async function claimNextRollEffects(memberId: string, effectIds: readonly string[]): Promise<string[]> {
  const { data, error } = await supabase.rpc("take_next_roll_effects", { p_member_id: memberId, p_effect_ids: [...effectIds] });
  if (error) throw error;
  return data ?? [];
}
