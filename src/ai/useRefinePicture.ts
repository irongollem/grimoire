import { ref } from "vue";
import { useCampaignStore } from "@/stores/campaign";
import { supabase } from "@/lib/supabase";
import type { BucketId } from "@/lib/storage";
import { edgeErrorMessage } from "@edge-shared/edgeError.ts";
import { wholeCredits } from "@edge-shared/credit-math.ts";
import { startAiQuotes, stopAiQuotes } from "@/ai/aiGenerationState";
import { cropToPicture, hasPaintedArea, prepareRefine, type RefineSelection } from "@/ai/refineCanvas";
import { useAiCredits } from "@/composables/ai/useAiCredits";
import { useLikenessGate } from "@/composables/ai/useLikenessGate";
import { useProviderConfig } from "@/composables/ai/useProviderConfig";
import { IMAGE_GEN_KINDS, useImageGenerationLog, type ImageGenKind } from "@/composables/ai/useImageGenerationLog";
import { useImageUpload } from "@/composables/useImageUpload";
import type { AiSize } from "@/scriptorium/illuminator/lib/aiPicture";
import { loadPicture } from "@/lib/loadPicture";
import { blobToBase64 } from "@/lib/blobToBase64";

/** What the server accepts as the instruction (`MAX_INSTRUCTION_LENGTH` in refine-picture). */
export const MAX_INSTRUCTION_LENGTH = 500;

export interface RefineOptions {
  pictureUrl: string;
  instruction: string;
  /** What the DM painted, or null/absent to let the change go anywhere. */
  brush?: RefineSelection | null;
  bucket: BucketId;
  /** The storage folder in place of the user id ("srd" for the admin's library art), as the picture block has it. */
  folderPrefix?: string;
  /** The block's Gallery kind; a row is logged only when it is one of the Gallery's kinds. */
  aiKind?: string;
  targetId?: string | null;
}

interface RefineResponse {
  image_b64: string | null;
  error?: string;
}

function isGalleryKind(kind: string | undefined): kind is ImageGenKind {
  return !!kind && (IMAGE_GEN_KINDS as readonly string[]).includes(kind);
}

/** What a refine costs at a size: the `entity_refine` price on OpenAI, which `refine-picture` charges. */
export function useRefinePictureCost() {
  const { costOf } = useAiCredits();
  const { imageMultiplierFor } = useProviderConfig();
  return {
    costFor: (size: AiSize) => wholeCredits(costOf("entity_refine", { size }) * imageMultiplierFor("openai")),
  };
}

/**
 * Refine a picture (#278): the existing picture comes back with only the change the DM described, through
 * `refine-picture`. An optional painted area limits the change. The result is stored in the entity's own bucket
 * and, for a Gallery kind, logged there. Resolves to null on a failure (the message is in `error`) and on the
 * DM declining the likeness notice (no error).
 */
export function useRefinePicture() {
  const campaign = useCampaignStore();
  const likeness = useLikenessGate();
  const { logImageGeneration } = useImageGenerationLog();
  const isRefining = ref(false);
  /** True only while the request runs, after the likeness notice: what the loading line is shown for. */
  const isWorking = ref(false);
  const error = ref<string | null>(null);

  async function refine(opts: RefineOptions): Promise<string | null> {
    if (isRefining.value) return null;
    if (!campaign.isAiEnabled) {
      error.value = "AI features are disabled for this campaign.";
      return null;
    }
    const campaignId = campaign.activeCampaign?.id;
    if (!campaignId) {
      error.value = "No active campaign selected.";
      return null;
    }
    const instruction = opts.instruction.trim();
    if (!instruction) {
      error.value = "Say what should change.";
      return null;
    }
    // Claimed before the first await: a second click while the likeness notice is open must not start a second run.
    isRefining.value = true;
    error.value = null;
    // The loading quotes are one shared rotation: stop them only if this run started them, or a decline here
    // freezes another generator's line.
    let quoting = false;
    try {
      if (!(await likeness.ensureLikenessAck())) return null;
      startAiQuotes("image");
      quoting = true;
      isWorking.value = true;
      const source = await loadPicture(opts.pictureUrl);
      const prepared = await prepareRefine(source, hasPaintedArea(opts.brush) ? opts.brush.brush : null);
      const body: Record<string, string> = {
        campaign_id: campaignId,
        size: prepared.layout.size,
        image_b64: await blobToBase64(prepared.image),
        instruction,
      };
      if (prepared.mask) body.mask_b64 = await blobToBase64(prepared.mask);

      const { data, error: fnError } = await supabase.functions.invoke("refine-picture", { body });
      if (fnError) throw new Error(await edgeErrorMessage(fnError));
      const res = data as RefineResponse;
      if (res?.error) throw new Error(res.error);
      if (!res?.image_b64) throw new Error("The refiner returned no image.");

      // refine-picture is OpenAI-only and always asks for webp, so the bytes are reliably webp.
      const bytes = Uint8Array.from(atob(res.image_b64), (c) => c.charCodeAt(0));
      const refined = await cropToPicture(new Blob([bytes], { type: "image/webp" }), prepared.layout);
      const file = new File([refined], "refined.webp", { type: "image/webp" });
      const { upload } = useImageUpload(opts.bucket, { folderPrefix: opts.folderPrefix });
      const url = await upload(file);
      if (!url) throw new Error("Failed to upload the refined picture.");

      if (isGalleryKind(opts.aiKind)) {
        void logImageGeneration({
          kind: opts.aiKind,
          imageUrl: url,
          targetId: opts.targetId ?? null,
          prompt: instruction,
          size: prepared.layout.size,
          provider: "openai",
        });
      }
      return url;
    } catch (e) {
      error.value = e instanceof Error ? e.message : "Refining the picture failed";
      return null;
    } finally {
      isRefining.value = false;
      isWorking.value = false;
      if (quoting) stopAiQuotes();
    }
  }

  return { isRefining, isWorking, error, refine };
}
