// What the narrator's `show` tool reads and writes (#1021): the campaign's handouts, its pictures, and the handing
// over of a handout. Everything here runs as the caller (the campaign's Dungeon Master), so the database decides
// what they may read and share; nothing is read with the service role.
import type { SupabaseClient } from "@supabase/supabase-js";
import { MAX_HANDOUTS_SHOWN, pictureUrl, type HandoutOffer, type PictureOf, type PlaceCard } from "../_shared/agent/show.ts";
import { UUID_RE } from "../_shared/agent/parse.ts";
import { audienceIncludes, audienceOf, audienceWithMember } from "../_shared/audience.ts";

/** The campaign's handouts the played character does not hold yet, by title. One more than is shown, so "and more" can be said. */
export async function loadHandouts(client: SupabaseClient, campaignId: string, memberId: string): Promise<HandoutOffer[]> {
  const { data, error } = await client
    .from("scriptorium_documents")
    .select("id, title, audience, audience_members")
    .eq("campaign_id", campaignId)
    .eq("kind", "handout")
    .order("title", { ascending: true })
    .limit(200);
  if (error) throw error;
  return (data ?? [])
    .filter((row) => !audienceIncludes(audienceOf(row), memberId))
    .slice(0, MAX_HANDOUTS_SHOWN + 1)
    .map((row) => ({ id: row.id as string, title: typeof row.title === "string" && row.title.trim() !== "" ? row.title.trim() : "An untitled handout" }));
}

/**
 * Hands a handout to the played character. `share_handout` sets who holds it, so the character is added to those
 * who already do: handing one over at the table never takes it from another player. A handout given to the party
 * is already held by every character, so nothing is written; one given to no one goes to this character alone.
 */
export async function giveHandout(client: SupabaseClient, campaignId: string, handoutId: string, memberId: string): Promise<void> {
  const found = await client.from("scriptorium_documents").select("audience, audience_members").eq("id", handoutId).eq("campaign_id", campaignId).eq("kind", "handout").maybeSingle();
  if (found.error) throw found.error;
  if (!found.data) throw new Error("the handout is no longer in this campaign");
  const after = audienceWithMember(audienceOf(found.data), memberId);
  if (after === null) return;
  const { error } = await client.rpc("share_handout", { p_document_id: handoutId, p_party_member_ids: after.audience_members });
  if (error) throw error;
}

/**
 * The campaign's own picture of a record and the name it is shown under. A character still in disguise is shown as
 * the disguise, or not at all: the true face is never shown before the reveal. An item or a creature may be a
 * shared library record (a text id). Null when there is no such record here or it has no picture.
 */
export async function loadPicture(client: SupabaseClient, campaignId: string, what: PictureOf, id: string): Promise<{ title: string; url: string } | null> {
  const picture = (title: unknown, raw: unknown): { title: string; url: string } | null => {
    const url = pictureUrl(raw);
    return url !== null && typeof title === "string" && title.trim() !== "" ? { title: title.trim(), url } : null;
  };
  if (what === "person") {
    const { data, error } = await client.from("npcs").select("name, portrait_url, disguise_name, disguise_portrait_url, is_revealed").eq("id", id).eq("campaign_id", campaignId).maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const disguised = typeof data.disguise_name === "string" && data.disguise_name.trim() !== "" && data.is_revealed !== true;
    return disguised ? picture(data.disguise_name, data.disguise_portrait_url) : picture(data.name, data.portrait_url);
  }
  const own = UUID_RE.test(id);
  if (what === "item") {
    const { data, error } = own
      ? await client.from("items").select("name, image_url").eq("id", id).eq("campaign_id", campaignId).maybeSingle()
      : await client.from("library_items").select("name, image_url").eq("id", id).maybeSingle();
    if (error) throw error;
    return data ? picture(data.name, data.image_url) : null;
  }
  const { data, error } = own
    ? await client.from("monsters").select("name, image_url").eq("id", id).eq("campaign_id", campaignId).maybeSingle()
    : await client.from("library_monsters").select("name, image_url").eq("id", id).maybeSingle();
  if (error) throw error;
  return data ? picture(data.name, data.image_url) : null;
}

const filled = (raw: unknown): boolean => typeof raw === "string" && raw.trim() !== "";

/** A place of the campaign as the Narrator may hand it over, or null when it is not this campaign's. */
export async function loadPlace(client: SupabaseClient, campaignId: string, id: string): Promise<PlaceCard | null> {
  const { data, error } = await client
    .from("locations")
    .select("name, image_url, map_url, map_layer_url, is_map_shared, book_nook_id")
    .eq("id", id)
    .eq("campaign_id", campaignId)
    .maybeSingle();
  if (error) throw error;
  if (!data || !filled(data.name)) return null;
  return {
    title: (data.name as string).trim(),
    url: pictureUrl(data.image_url),
    hasMapPicture: filled(data.map_url) || filled(data.map_layer_url),
    mapShared: data.is_map_shared === true,
    hasNook: typeof data.book_nook_id === "string",
  };
}
