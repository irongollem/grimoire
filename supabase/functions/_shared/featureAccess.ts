// A feature released to chosen accounts only (#1021; migration `20261119125826`). The AI table and what hangs off
// it is open in a campaign only when the campaign's OWNER has been granted it by an app admin (`feature_access`).
//
// Every function of the table asks here with the service-role client, in the query that loads its campaign, and
// reports a campaign whose owner has no grant as one with AI off: each handler already refuses that, quietly where
// it must be quiet, so there is one gate and no second set of refusals to keep in step.

import type { SupabaseClient } from "@supabase/supabase-js";
import { levelAllows } from "./aiLevels.ts";

export type GatedFeature = "ai_table";

/** Whether this account has been granted the feature. A failed read is "no": a limited release fails closed. */
export async function hasFeature(admin: SupabaseClient, userId: string, feature: GatedFeature): Promise<boolean> {
  const { data, error } = await admin.from("feature_access").select("user_id").eq("user_id", userId).eq("feature", feature).maybeSingle();
  if (error) {
    console.error("feature_access read failed:", error.message);
    return false;
  }
  return data !== null;
}

/**
 * Whether the AI table is open in a campaign: its owner chose Everything, and has been granted the table. Every handler
 * of the table refuses when not. A campaign short of Everything is not looked up.
 */
export async function tableAiEnabled(admin: SupabaseClient, campaign: { user_id: unknown; ai_level: unknown }): Promise<boolean> {
  if (!levelAllows(campaign.ai_level, "everything") || typeof campaign.user_id !== "string") return false;
  return hasFeature(admin, campaign.user_id, "ai_table");
}
