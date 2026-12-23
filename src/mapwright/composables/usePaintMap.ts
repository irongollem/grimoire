/**
 * The optional AI finish on a kept map (#1456, M3d): paint it, check the painting, and write it to the place only on
 * accept; or go back to the drawn map. UI-free: the screen asks its own questions and checks the credits before
 * `start` and `retry`.
 *
 * A painting is paid for when it arrives, so it is held until the DM accepts or discards it: a failed accept, or a
 * failed new try, leaves it in `checking`.
 */
import { computed, onScopeDispose, ref, toValue, type MaybeRefOrGetter } from "vue";
import { useQueryClient } from "@tanstack/vue-query";
import { startAiQuotes, stopAiQuotes } from "@/ai/aiGenerationState";
import { useAiCredits } from "@/composables/ai/useAiCredits";
import { useCampaignProviders } from "@/composables/ai/useCampaignProviders";
import { useImageGenerationLog } from "@/composables/ai/useImageGenerationLog";
import { LOCATIONS_QUERY_KEY } from "@/composables/locations/useLocations";
import { useImageUpload } from "@/composables/useImageUpload";
import { blobToBase64 } from "@/lib/blobToBase64";
import { deleteLocalMap } from "@/lib/mapImport/localMedia";
import { MAP_STILL_MAX_PX } from "@/lib/mapImport/mapStill";
import { reportHandledError } from "@/lib/observability/sentry";
import { releaseStoredUrl, uploadWithVariants } from "@/lib/storage";
import { getCurrentUser, supabase } from "@/lib/supabase";
import { inkPixelRatio } from "@/mapwright/composables/useInkPreview";
import { fitPaintInput, layBack } from "@/mapwright/lib/paint/fit";
import { encodeMarked, readPainting } from "@/mapwright/lib/paint/mark";
import { renderDrawn, renderPlates, type PlateInputs } from "@/mapwright/lib/paint/plates";
import { PlaceChanged, readRow, whatChanged, type GuardedRow } from "@/mapwright/lib/place/guardedRow";
import { screenUnits } from "@/mapwright/lib/place/units";
import { planKey } from "@/mapwright/public/painting";
import { parseMapRecipe, stampRecipe, type MapRecipe } from "@/mapwright/public/placeRecipe";
import type { View } from "@/mapwright/public/types";
import { useCampaignStore } from "@/stores/campaign";
import type { Json } from "@/types/database.generated";
import type { Location } from "@/types/location.types";
import { edgeErrorMessage } from "@edge-shared/edgeError.ts";
import { STYLE_CHARGE_SIZE } from "@edge-shared/imageSize.ts";
import type { MapPaintLookId } from "@edge-shared/mapStylePrompt.ts";

export type PaintPhase = "idle" | "painting" | "checking" | "saving";

export type PaintPlace = GuardedRow & Pick<Location, "id" | "name" | "campaign_id">;

interface Painting {
  /** The place as it was when painting began: accept writes only over this. */
  place: PaintPlace;
  look: MapPaintLookId;
  picture: Blob;
  printed: string[];
}

/** What a stored place says it was drawn from, or why it cannot be drawn again. */
function keptMap(place: Pick<GuardedRow, "map_recipe" | "map_url">): { recipe: MapRecipe; view: View } {
  const recipe = parseMapRecipe(place.map_recipe);
  if (!recipe?.keptView || !place.map_url) throw new Error("Keep the map first. The painting is made from the kept map.");
  return { recipe, view: recipe.keptView };
}

export function usePaintMap(options: {
  /** The place as the screen opened it, so its row is the kept map. */
  place: MaybeRefOrGetter<PaintPlace | null | undefined>;
  /** Names of the places beneath it, which no drawing letters. */
  unlettered: MaybeRefOrGetter<readonly string[]>;
}) {
  const campaigns = useCampaignStore();
  const queryClient = useQueryClient();
  const { costOf } = useAiCredits();
  const { imageProvider, imageCredits } = useCampaignProviders();
  const { logImageGeneration } = useImageGenerationLog();
  const { upload, uploadError } = useImageUpload("location-images", { maxPx: MAP_STILL_MAX_PX });

  const phase = ref<PaintPhase>("idle");
  const resultUrl = ref<string | null>(null);
  /** The painting came back in a different shape from the one sent. */
  const drifted = ref(false);
  const error = ref<string | null>(null);
  /** Null while the provider is unknown. */
  const cost = computed(() => imageCredits(costOf("map_style_generation", { size: STYLE_CHARGE_SIZE })));
  /** Something would be lost, or is on its way: the leave guard asks. */
  const pending = computed(() => phase.value !== "idle");

  let painting: Painting | null = null;
  let asked: { look: MapPaintLookId; suffix: string } | null = null;
  let disposed = false;

  function drop() {
    painting = null;
    if (resultUrl.value) URL.revokeObjectURL(resultUrl.value);
    resultUrl.value = null;
    drifted.value = false;
  }

  onScopeDispose(() => {
    disposed = true;
    drop();
  });

  const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

  function plateInputs(place: PaintPlace, recipe: MapRecipe, view: View): PlateInputs {
    return {
      recipe,
      view,
      units: screenUnits(place.map_scale),
      name: place.name,
      unlettered: toValue(options.unlettered),
      pixelRatio: inkPixelRatio("png", "final"),
    };
  }

  /** A held painting is replaced only once the new one is here. */
  async function paint(look: MapPaintLookId, suffix: string): Promise<void> {
    phase.value = "painting";
    error.value = null;
    asked = { look, suffix };
    startAiQuotes("map");
    try {
      const place = toValue(options.place);
      if (!place) throw new Error("There is no map to paint yet.");
      const { recipe, view } = keptMap(place);
      // The price and the provider are the active campaign's, and the render is charged to the place's.
      const campaignId = place.campaign_id;
      if (!campaignId || campaignId !== campaigns.activeCampaign?.id) {
        throw new Error("Switch to this place's campaign to paint its map.");
      }
      const provider = imageProvider.value;
      if (!provider || cost.value === null) throw new Error("AI images aren't available right now. Try again in a moment.");

      const plates = await renderPlates(plateInputs(place, recipe, view));
      const input = await fitPaintInput(plates.bare, provider);
      const image_b64 = await blobToBase64(input.png);
      // A DM who left while the plates were drawn is not charged for a picture nobody will see.
      if (disposed) return;
      const { data, error: failed } = await supabase.functions.invoke<{ image_b64?: string; error?: string }>("style-map", {
        body: {
          campaign_id: campaignId,
          image_b64,
          subject: recipe.maker,
          preset_id: look,
          map_name: place.name,
          prompt_suffix: suffix.trim() || null,
        },
      });
      if (failed) throw new Error(await edgeErrorMessage(failed));
      if (!data?.image_b64) throw new Error(data?.error ?? "Generation failed");

      const raw = await readPainting(data.image_b64);
      const laid = await layBack(raw.picture, plates.lettering, input.crop, input.sent);
      const picture = await encodeMarked(laid.canvas, raw.mark);
      if (disposed) return;
      drop();
      painting = { place, look, picture, printed: plates.printed };
      resultUrl.value = URL.createObjectURL(picture);
      drifted.value = laid.drifted;
    } catch (e) {
      error.value = message(e);
    } finally {
      stopAiQuotes();
      phase.value = painting ? "checking" : "idle";
    }
  }

  function start(look: MapPaintLookId, suffix: string): Promise<void> {
    return phase.value === "idle" ? paint(look, suffix) : Promise.resolve();
  }

  /** The same look and words again, at the same price. */
  function retry(): Promise<void> {
    if (!asked || phase.value === "painting" || phase.value === "saving") return Promise.resolve();
    return paint(asked.look, asked.suffix);
  }

  function discard() {
    if (phase.value !== "checking") return;
    drop();
    error.value = null;
    phase.value = "idle";
  }

  /**
   * Writes a new picture and its recipe over the row the DM was looking at, as Keep does. The upload is released when
   * it was not written; the server refuses that if the write landed after all.
   */
  async function replacePicture(opened: PaintPlace, url: string, recipeFor: (held: MapRecipe, view: View) => MapRecipe) {
    let written = false;
    try {
      for (let attempt = 0; attempt < 2 && !written; attempt++) {
        const row = await readRow(opened.id);
        // An earlier try whose reply was lost: the same bytes have the same address, so it is already in place.
        if (row.map_url === url) {
          written = true;
          break;
        }
        // Pins are not written here, so one added in another tab must not strand a paid painting.
        const difference = whatChanged(opened, { ...row, map_pins: opened.map_pins });
        if (difference) throw new PlaceChanged(difference);
        const { recipe, view } = keptMap(row);
        const { data, error: failed } = await supabase
          .from("locations")
          // An interface has no index signature, so it does not satisfy Json on its own.
          .update({ map_url: url, map_recipe: stampRecipe(recipeFor(recipe, view), url, view) as unknown as Json })
          .eq("id", row.id)
          .eq("updated_at", row.updated_at)
          .select("id");
        if (failed) throw failed;
        written = data.length > 0;
      }
      if (!written) throw new Error("The place changed while the map was being saved. Try again.");
    } finally {
      if (!written) {
        await releaseStoredUrl(url).catch((err: unknown) => reportHandledError(err, "mapwright:release-unkept"));
      }
    }
    // The map is on the place from here: nothing below may report it as unsaved.
    await deleteLocalMap(opened.id).catch((err: unknown) => reportHandledError(err, "mapwright:forget-local-map"));
    void queryClient.invalidateQueries({ queryKey: [LOCATIONS_QUERY_KEY] });
  }

  /** True once the painting is on the place. False leaves it here to be accepted again. */
  async function accept(): Promise<boolean> {
    const held = painting;
    if (phase.value !== "checking" || !held) return false;
    phase.value = "saving";
    error.value = null;
    try {
      const user = getCurrentUser();
      if (!user) throw new Error("Not authenticated");
      // Not through `useImageUpload`: it encodes again, and the painting is already the file to keep.
      const url = await uploadWithVariants({ bucket: "locationImages", userId: user.id, blob: held.picture });
      if (!url) throw new Error("The painting could not be uploaded.");
      await replacePicture(held.place, url, (recipe) => ({
        ...recipe,
        printed: held.printed,
        painted: { plan: planKey(recipe), look: held.look },
      }));
      void logImageGeneration({
        kind: "map",
        imageUrl: url,
        prompt: `${held.place.name}, ${held.look} painting`,
        targetId: held.place.id,
        targetColumn: "map_url",
        campaignId: held.place.campaign_id ?? undefined,
      });
      drop();
      phase.value = "idle";
      return true;
    } catch (e) {
      error.value = message(e);
      phase.value = "checking";
      return false;
    }
  }

  /** Draws the stored recipe again and puts it where the painting was; the server releases the painting. Free. */
  async function backToDrawn(): Promise<boolean> {
    const place = toValue(options.place);
    if (phase.value !== "idle" || !place) return false;
    phase.value = "saving";
    error.value = null;
    try {
      const { recipe, view } = keptMap(place);
      const drawn = await renderDrawn(plateInputs(place, recipe, view));
      const url = await upload(new File([drawn.png], "map.png", { type: "image/png" }));
      if (!url) throw new Error(uploadError.value ?? "The map could not be uploaded.");
      await replacePicture(place, url, ({ painted: _painted, ...unpainted }) => ({ ...unpainted, printed: drawn.printed }));
      return true;
    } catch (e) {
      error.value = message(e);
      return false;
    } finally {
      phase.value = "idle";
    }
  }

  return { phase, pending, resultUrl, drifted, cost, error, start, retry, accept, discard, backToDrawn };
}
