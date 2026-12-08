import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { readJson } from "@/lib/readJson";
import { OPEN_BOOK_KEY, OPEN_BOOK_RELEASES_KEY } from "@/lib/campaignLiveSync/registry";
import type { OpenBookPreview, OpenBookRelease, OpenBookSnapshot, OpenBookStats } from "@/types/openBook.types";

/** Every column but `snapshot`, which is the bulk of a row and is read only when one release is opened. */
export const RELEASE_LIST_COLUMNS = "id, campaign_id, created_by, number, note, stats, pdf_url, created_at, updated_at";

export function openBookReleasesKey(campaignId: string | null) {
  return [OPEN_BOOK_RELEASES_KEY, campaignId] as const;
}

export function releaseSnapshotKey(releaseId: string | null) {
  return [OPEN_BOOK_RELEASES_KEY, "snapshot", releaseId] as const;
}

export function openBookPreviewKey(campaignId: string | null) {
  return [OPEN_BOOK_KEY, "preview", campaignId] as const;
}

/** Releases of the campaign's book, newest first, without their snapshots. */
export function useOpenBookReleases(campaignId: MaybeRefOrGetter<string | null | undefined>) {
  const id = computed(() => toValue(campaignId) ?? null);
  return useQuery({
    queryKey: computed(() => openBookReleasesKey(id.value)),
    queryFn: async (): Promise<OpenBookRelease[]> => {
      if (id.value === null) throw new Error("useOpenBookReleases fetched without a campaign");
      const { data, error } = await supabase
        .from("open_book_releases")
        .select(RELEASE_LIST_COLUMNS)
        .eq("campaign_id", id.value)
        .order("number", { ascending: false });
      if (error) throw error;
      return data as unknown as OpenBookRelease[];
    },
    enabled: computed(() => id.value !== null),
  });
}

/** Freezes the book as it stands now into a new release and makes it the live one. */
export function useReleaseOpenBook() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ campaignId, note }: { campaignId: string; note?: string | null }) => {
      const { data, error } = await supabase.rpc("release_open_book", {
        p_campaign_id: campaignId,
        p_note: note ?? undefined,
      });
      if (error) throw error;
      return { ...data, stats: readJson<OpenBookStats>(data.stats) } satisfies OpenBookRelease;
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: [OPEN_BOOK_RELEASES_KEY] }),
        queryClient.invalidateQueries({ queryKey: [OPEN_BOOK_KEY] }),
      ]);
    },
  });
}

/** Deletes a release. The live one is refused silently by RLS, so the row is read back to say so. */
export function useDeleteRelease() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ campaignId, releaseId }: { campaignId: string; releaseId: string }) => {
      const { data, error } = await supabase
        .from("open_book_releases")
        .delete()
        .eq("campaign_id", campaignId)
        .eq("id", releaseId)
        .select("id");
      if (error) throw error;
      if (data.length === 0) throw new Error("The live release cannot be deleted; put another back first.");
      // The release's PDF is released by the server once the row is gone (#1422).
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [OPEN_BOOK_RELEASES_KEY] }),
  });
}

/**
 * Records the PDF exported for a release (`pdf_url` is one of the two columns the owner may update). The file it
 * replaces is released by the server once the row no longer names it, so a reader never follows a link to a deleted file.
 */
export function useSetReleasePdf() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      campaignId,
      releaseId,
      pdfUrl,
    }: {
      campaignId: string;
      releaseId: string;
      pdfUrl: string;
    }) => {
      const { data, error } = await supabase
        .from("open_book_releases")
        .update({ pdf_url: pdfUrl })
        .eq("campaign_id", campaignId)
        .eq("id", releaseId)
        .select("id");
      if (error) throw error;
      if (data.length === 0) throw new Error("That release is no longer in the book.");
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [OPEN_BOOK_RELEASES_KEY] }),
  });
}

/** What a release made now would hold. Not live: it is read when the panel opens and again on request. */
export function useOpenBookPreview(
  campaignId: MaybeRefOrGetter<string | null | undefined>,
  enabled: MaybeRefOrGetter<boolean>,
) {
  const id = computed(() => toValue(campaignId) ?? null);
  return useQuery({
    queryKey: computed(() => openBookPreviewKey(id.value)),
    queryFn: async (): Promise<OpenBookPreview | null> => {
      if (id.value === null) throw new Error("useOpenBookPreview fetched without a campaign");
      const { data, error } = await supabase.rpc("preview_open_book", { p_campaign_id: id.value });
      if (error) throw error;
      return data as OpenBookPreview | null;
    },
    enabled: computed(() => id.value !== null && toValue(enabled)),
    staleTime: 0,
    gcTime: 0,
  });
}

/** One release's frozen book, read from its row. */
export async function fetchReleaseSnapshot(campaignId: string, releaseId: string): Promise<OpenBookSnapshot> {
  const { data, error } = await supabase
    .from("open_book_releases")
    .select("snapshot")
    .eq("campaign_id", campaignId)
    .eq("id", releaseId)
    .single();
  if (error) throw error;
  return (data as unknown as { snapshot: OpenBookSnapshot }).snapshot;
}

/** One release's frozen book, for the diff against the next. Immutable, so it is never refetched on its own. */
export function useReleaseSnapshot(
  releaseId: MaybeRefOrGetter<string | null | undefined>,
  enabled: MaybeRefOrGetter<boolean>,
  campaignId: MaybeRefOrGetter<string | null | undefined>,
) {
  const id = computed(() => toValue(releaseId) ?? null);
  const cid = computed(() => toValue(campaignId) ?? null);
  return useQuery({
    queryKey: computed(() => releaseSnapshotKey(id.value)),
    queryFn: async (): Promise<OpenBookSnapshot> => {
      if (id.value === null || cid.value === null) throw new Error("useReleaseSnapshot fetched without a release");
      return fetchReleaseSnapshot(cid.value, id.value);
    },
    enabled: computed(() => id.value !== null && cid.value !== null && toValue(enabled)),
    staleTime: Infinity,
  });
}
