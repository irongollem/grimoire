/**
 * The files a campaign delete leaves behind that the server does not release by itself (#963).
 *
 * Pictures are not here: the release trigger on every table that can hold a URL queues the files a cascaded
 * delete takes with it, and the nightly drain deletes those nothing else uses (#1422, `context/architecture/
 * integrations.md` "Releasing files"). What stays is storage no row names by URL:
 *
 * - `document_imports.source_paths` are paths in the private `import-documents` bucket, owned by that one row, so
 *   {@link campaignImportSourcePaths} hands them back for a direct delete. An import still in review when the campaign
 *   goes is the only case that reaches here; the rest are already removed.
 * - `minis` model files (`glb_path`, `stl_path`, `extra_paths`) live in the service-managed `mini-models` bucket, which
 *   no client may delete from. {@link deleteCampaignMinis} hands the campaign to `forge-mini`'s `delete_campaign`
 *   action instead, which removes each mini the way deleting one does: files, credit hold, row. It has to run *before*
 *   the delete, because the row is the only thing that names a mini's folder, and a failure refuses the delete rather
 *   than leaking the files.
 * - The voice clips of the AI table and the note recordings, in stores of their own (see below).
 *
 * Reads are the caller's own rows (`user_id`), because RLS is a ceiling, not a filter: a DM can read other members'
 * rows in their campaign. A demo campaign returns nothing: its copy points at the template author's files by design
 * (`context/features/demo-campaign.md`).
 */

import { supabase } from "@/lib/supabase";
import { IMPORT_DOCUMENTS_BUCKET } from "@/lib/documentImport/limits";
import { edgeErrorMessage } from "@edge-shared/edgeError.ts";

/** Whether the caller owns this campaign and it is not a demo (whose files are the template author's). */
async function ownsDeletableCampaign(campaignId: string, userId: string): Promise<boolean> {
  const { data: campaign, error } = await supabase
    .from("campaigns")
    .select("id, demo_source")
    .eq("id", campaignId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return !!campaign && !campaign.demo_source;
}

/**
 * Storage paths of the caller's document imports in this campaign, for the
 * delete to remove from `import-documents` afterwards (#963). Throws on a failed
 * read, so the caller can refuse to delete rather than delete and leak. A demo campaign returns nothing.
 */
export async function campaignImportSourcePaths(campaignId: string, userId: string): Promise<string[]> {
  if (!(await ownsDeletableCampaign(campaignId, userId))) return [];
  const { data, error } = await supabase
    .from("document_imports")
    .select("source_paths")
    .eq("campaign_id", campaignId)
    .eq("user_id", userId);
  if (error) throw error;
  return (data ?? []).flatMap((row) => row.source_paths.filter((path: string) => !!path));
}

/** Remove import pages by path. Throws on a storage error so the caller can report it. */
export async function deleteImportSourcePaths(paths: readonly string[]): Promise<void> {
  if (!paths.length) return;
  const { error } = await supabase.storage.from(IMPORT_DOCUMENTS_BUCKET).remove([...paths]);
  if (error) throw error;
}

/**
 * Removes every mini in the campaign, whoever made it, through `forge-mini`
 * (#963). Counted first, because the DM reads every mini in their campaign and
 * almost no campaign has one: the edge function is only asked when there is
 * something to delete. Throws on any failure, so the caller can refuse to
 * delete the campaign.
 */
export async function deleteCampaignMinis(campaignId: string): Promise<void> {
  const { count, error } = await supabase
    .from("minis")
    .select("id", { count: "exact", head: true })
    .eq("campaign_id", campaignId);
  if (error) throw error;
  if (!count) return;
  const { error: invokeError } = await supabase.functions.invoke("forge-mini", {
    body: { action: "delete_campaign", campaign_id: campaignId },
  });
  if (invokeError) throw new Error(await edgeErrorMessage(invokeError));
}

/**
 * Removes the voice clips of the caller's sittings at the AI table in a campaign (#1021), before the campaign is
 * deleted. The clips are in a store of their own, named by campaign and sitting, and the sittings' rows (which the
 * campaign's delete takes) are the only record of them. Almost no campaign has a sitting: the edge function is only
 * asked when there is one. Throws on any failure, so the caller can refuse to delete the campaign.
 */
export async function deleteCampaignVoiceClips(campaignId: string, userId: string): Promise<void> {
  const { count, error } = await supabase
    .from("agent_sessions")
    .select("id", { count: "exact", head: true })
    .eq("campaign_id", campaignId)
    .eq("user_id", userId);
  if (error) throw error;
  if (!count) return;
  const { error: invokeError } = await supabase.functions.invoke("agent-forget", { body: { campaignId, allClips: true } });
  if (invokeError) throw new Error(await edgeErrorMessage(invokeError));
}

/**
 * Asks the server to remove a campaign's note recordings that nothing refers to any more (#1021 row 19): after a
 * note is deleted, or the whole campaign. The recordings are in a store only the server reaches, so the page can
 * only ask. Never throws: a recording left behind costs storage, never the delete that came before it.
 */
export async function sweepNoteReadings(campaignId: string): Promise<void> {
  try {
    const { error } = await supabase.functions.invoke("note-reading", { body: { action: "sweep", campaignId } });
    if (error) console.error("sweeping note recordings failed:", await edgeErrorMessage(error));
  } catch (error) {
    console.error("sweeping note recordings failed:", error);
  }
}
