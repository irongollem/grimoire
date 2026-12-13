import type { SupabaseClient } from "@supabase/supabase-js";
import { isUuid } from "../../../src/lib/library/contentIdentity.ts";

/**
 * Whether `sessionId` is the campaign's open session: started and not ended (at most one, `campaign_sessions_one_open`).
 * The service-role client bypasses RLS, so the campaign is scoped in the query itself.
 */
export async function isOpenCampaignSession(admin: SupabaseClient, campaignId: string, sessionId: string): Promise<boolean> {
  // A value that is no uuid names no session; asking the database would fail on the cast rather than answer no.
  if (!isUuid(sessionId)) return false;
  const { data, error } = await admin
    .from("campaign_sessions")
    .select("id")
    .eq("id", sessionId)
    .eq("campaign_id", campaignId)
    .not("started_at", "is", null)
    .is("ended_at", null)
    .maybeSingle();
  if (error) throw new Error(`campaign_sessions: ${error.message}`);
  return data !== null;
}

/** The session question as the fight's handler asks it, bound to the campaign the caller was authorised for. */
export function sessionDeps(admin: SupabaseClient, campaignId: string) {
  return { isOpenCampaignSession: (sessionId: string) => isOpenCampaignSession(admin, campaignId, sessionId) };
}
