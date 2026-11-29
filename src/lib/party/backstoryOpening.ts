import { supabase } from "@/lib/supabase";

/**
 * Reads and writes of a character's private backstory opening ("Before play"), kept in `party_member_backstories`
 * apart from the party member row: the public About (`party_members.player_description`) is read by the whole
 * campaign, this only by the character's owner, the player seated at it and the campaign's DM (#1290). Plain
 * functions, so `lib/` code and an off-screen app with no query client can call them; the hooks over them are in
 * `composables/party/usePartyMemberBackstory.ts`.
 */

/** The opening, or null when none is written yet or the caller may not read it (RLS answers with no row, not an error). */
export async function fetchBackstoryOpening(partyMemberId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from("party_member_backstories")
    .select("opening")
    .eq("party_member_id", partyMemberId)
    .maybeSingle();
  if (error) throw error;
  return data?.opening ?? null;
}

export async function saveBackstoryOpening(partyMemberId: string, opening: string | null): Promise<void> {
  const { error } = await supabase
    .from("party_member_backstories")
    .upsert({ party_member_id: partyMemberId, opening }, { onConflict: "party_member_id" });
  if (error) throw error;
}
