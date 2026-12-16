/**
 * Refine an entity's picture (#278): the DM says what to change ("make the cloak green") and the existing
 * picture comes back with only that change, the composition kept.
 *
 * Cloned from illuminate-picture: OpenAI only (edit masks are an OpenAI feature) and PLATFORM KEYS ONLY. The
 * client sends the picture it drew from its own canvas as PNG bytes, with an optional mask; the server never
 * fetches a URL the client names. Synchronous, no upload here: the client stores the returned bytes, which carry
 * the AI-made mark (EU AI Act Art 50(2)).
 *
 * There is no document to check: the picture belongs to an entity the client is editing. Authorization is the
 * account gate, DM of the campaign with AI on, and the likeness acknowledgement. A refine changes a picture
 * that may be an uploaded photo of a real person, so the acknowledgement is always required (the client
 * pre-flights the same check through useLikenessGate).
 */
import { serve } from "std/http/server.ts";
import { createClient } from "@supabase/supabase-js";
import { fetchPlatformKeys } from "../_shared/platform-keys.ts";
import { fetchProviderConfigs, applyMultiplier } from "../_shared/provider-config.ts";
import { fetchCreditCost, sizeMultiplier, wholeCredits } from "../_shared/credits.ts";
import { checkRateLimit } from "../_shared/rate-limit.ts";
import { generateImage, resolveImageProvider } from "../_shared/imageGen.ts";
import { resolveImageQuality } from "../_shared/imageQuality.ts";
import { isPromptRejected } from "../_shared/moderation.ts";
import { generationRefusal } from "../_shared/accountGate.ts";
import { markGeneratedImageB64 } from "../_shared/provenance/mark.ts";
import { hasLikenessAcknowledgement } from "../_shared/provenance/likeness-gate.ts";
import type { AiProvenance } from "../_shared/provenance/types.ts";
import { pngBlob } from "../_shared/pngRequest.ts";
import { serveUser } from "../_shared/pipeline/serveUser.ts";
import { json, jsonError, rateLimited, readJsonBody } from "../_shared/pipeline/respond.ts";
import { loadAiCampaign } from "../_shared/pipeline/aiCampaign.ts";
import { withCreditHold } from "../_shared/pipeline/creditHold.ts";
import { refinePrompt, validateRefineRequest } from "./validateRefineRequest.ts";

/** What one call is priced and logged as: a row in ai_generation_credit_costs. */
const GENERATION_TYPE = "entity_refine";

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

serve(serveUser(async ({ user, req, report }) => {
  const accountRefusal = await generationRefusal(admin, user.id);
  if (accountRefusal) return accountRefusal;

  const body = await readJsonBody(req);
  if (!body) return jsonError(400, "invalid_body", "The request was not valid.");
  const validation = validateRefineRequest(body);
  if (!validation.ok) return jsonError(400, validation.error, "That picture request was not valid.");
  const { campaign_id: campaignId, size, image_b64, mask_b64, instruction } = validation.request;

  // Cheap, early, before any credit reservation: DM first, then the AI setting.
  const load = await loadAiCampaign(admin, campaignId, user.id, { call: "refine-picture" });
  if (!load.ok) return load.response;

  // Always required: any entity picture may be an uploaded photo of a real person, and a refine changes it.
  if (!(await hasLikenessAcknowledgement(admin, user.id))) {
    return jsonError(403, "likeness_acknowledgement_required", "Acknowledge the likeness notice before refining a picture.");
  }

  const [platformKeys, providerConfigs] = await Promise.all([
    fetchPlatformKeys(admin, ["openai"]),
    fetchProviderConfigs(admin, ["openai"]),
  ]);
  const img = resolveImageProvider({
    imageProvider: "openai",
    pinned: true, // edit masks are an OpenAI-only capability
    platformKeys: { openai: platformKeys.openai },
    providerConfigs,
  });
  if (!img) return jsonError(422, "no_image_provider", "No image provider is configured.");

  // Throttle before any work the caller can make the server do.
  if (!(await checkRateLimit(admin, user.id, "ai_generation"))) return rateLimited();

  const baseCost = await fetchCreditCost(admin, GENERATION_TYPE);
  const cost = wholeCredits(applyMultiplier(baseCost, img.imageMultiplier) * sizeMultiplier(size));
  const quality = await resolveImageQuality(admin, GENERATION_TYPE, img);

  return withCreditHold(admin, { payerId: user.id, reason: GENERATION_TYPE, cost, report }, async (hold) => {
    let imgResult;
    try {
      imgResult = await generateImage({
        provider: img.provider, model: img.model, apiKey: img.apiKey,
        screening: { apiKey: img.moderationKey, admin, userId: user.id, generationType: GENERATION_TYPE },
        prompt: refinePrompt(instruction, Boolean(mask_b64)), size, quality, boostStyle: false,
        sourceImages: [pngBlob(image_b64)],
        mask: mask_b64 ? pngBlob(mask_b64) : undefined,
        background: "opaque",
      });
    } catch (e) {
      if (isPromptRejected(e)) return jsonError(400, "prompt_rejected", e.message);
      console.error("Refine picture failed:", e);
      return jsonError(502, "generation_failed", e instanceof Error ? e.message : "The picture could not be refined");
    }

    hold.charge(GENERATION_TYPE, {
      cost,
      log: {
        model: img.model, quality, size,
        provider: imgResult.usage.provider, image_count: 1,
        input_tokens:       imgResult.usage.input_tokens       || undefined,
        input_image_tokens: imgResult.usage.input_image_tokens || undefined,
        output_tokens:      imgResult.usage.output_tokens      || undefined,
      },
    });

    // EU AI Act Art 50(2): mark before the bytes leave this pipeline (the client uploads image_b64). A failure
    // throws, and the hold then writes the charge as a free line.
    const prov: AiProvenance = {
      generatorType: GENERATION_TYPE,
      provider: imgResult.usage.provider,
      model: img.model,
      generatedAt: new Date().toISOString(),
      edited: false,
    };
    return json({ image_b64: markGeneratedImageB64(imgResult.b64, imgResult.contentType, prov) });
  });
}));
