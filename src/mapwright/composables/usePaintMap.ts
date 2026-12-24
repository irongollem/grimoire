/**
 * The optional AI finish on a kept map (#1456, M3d): paint it, check the painting, and write it to the place only on
 * accept; or go back to the drawn map. UI-free: the screen asks its own questions and checks the credits before
 * `start`.
 *
 * A painting is paid for when it arrives, so it is held until the DM accepts or discards it: a failed accept, or a
 * failed new try, leaves it in `checking`.
 */
import { computed, onScopeDispose, ref, shallowRef, toValue, type MaybeRefOrGetter } from "vue";
import { useQueryClient } from "@tanstack/vue-query";
import { startAiQuotes, stopAiQuotes } from "@/ai/aiGenerationState";
import { useAiCredits } from "@/composables/ai/useAiCredits";
import { useCampaignProviders } from "@/composables/ai/useCampaignProviders";
import { useImageGenerationLog } from "@/composables/ai/useImageGenerationLog";
import { LOCATIONS_QUERY_KEY } from "@/composables/locations/useLocations";
import { useImageUpload } from "@/composables/useImageUpload";
import { blobToBase64 } from "@/lib/blobToBase64";
import { downloadBlob } from "@/lib/downloadBlob";
import { deleteLocalMap } from "@/lib/mapImport/localMedia";
import { MAP_STILL_MAX_PX } from "@/lib/mapImport/mapStill";
import { reportHandledError } from "@/lib/observability/sentry";
import { releaseStoredUrl, uploadWithVariants } from "@/lib/storage";
import { getCurrentUser, supabase } from "@/lib/supabase";
import { inkPixelRatio } from "@/mapwright/composables/useInkPreview";
import { fitPaintInput, layBack } from "@/mapwright/lib/paint/fit";
import { encodeMarked, readPainting } from "@/mapwright/lib/paint/mark";
import { renderDrawn, renderPlates, type PlateInputs } from "@/mapwright/lib/paint/plates";
import { PlaceChanged, readRow, whatChanged, type FreshRow, type GuardedRow } from "@/mapwright/lib/place/guardedRow";
import { screenUnits } from "@/mapwright/lib/place/units";
import { letteringOf, planKey, sameView } from "@/mapwright/public/painting";
import { offersGeneratedMap, parseMapRecipe, stampRecipe, type MapRecipe } from "@/mapwright/public/placeRecipe";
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
  url: string;
  /** The painting came back in a different shape from the one sent. */
  drifted: boolean;
  /** It is on the DM's device as a file. */
  saved: boolean;
  /** The place as it was when painting began: accept writes only over this. */
  place: PaintPlace;
  look: MapPaintLookId;
  picture: Blob;
  printed: string[];
  /** The small names it was asked to do without. */
  left: string[];
  /** What it was painted from: it may go over a later row that still draws this sheet in this frame. */
  plan: string;
  view: View;
}

/** How the row differs from the place as opened, or null. Pins are not written here, so they do not count. */
function changedSince(opened: PaintPlace, row: FreshRow): string | null {
  const difference = whatChanged(opened, { ...row, map_pins: opened.map_pins });
  return difference ?? (row.name === opened.name ? null : "This place was renamed elsewhere.");
}

/** Why a finished painting cannot go on this row, or null: the sheet and the frame are still the ones painted. */
function whyNotOn(held: Painting, row: FreshRow): string | null {
  const recipe = parseMapRecipe(row.map_recipe);
  const same =
    offersGeneratedMap(row) && !!recipe?.keptView && sameView(recipe.keptView, held.view) && planKey(recipe, letteringOf(row)) === held.plan;
  return same ? null : (changedSince(held.place, row) ?? "This place was changed elsewhere.");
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
  /** Every painting paid for and not yet accepted or left, oldest first; a new try adds one. */
  const takes = shallowRef<Painting[]>([]);
  const chosen = ref(0);
  const held = computed(() => takes.value[chosen.value] ?? null);
  /** The look of each held painting, oldest first. */
  const takeLooks = computed(() => takes.value.map((take) => take.look));
  const resultUrl = computed(() => held.value?.url ?? null);
  const drifted = computed(() => held.value?.drifted ?? false);
  /** The kept map drawn afresh, to compare against: the place's own picture may be an earlier painting. */
  const drawnUrl = ref<string | null>(null);
  /** The place changed so that the held painting cannot go on it; only saving it as a file is left. */
  const stranded = ref(false);
  /** Every held painting is on the DM's device, so leaving loses nothing. */
  const saved = computed(() => takes.value.length > 0 && takes.value.every((take) => take.saved));
  const error = ref<string | null>(null);
  /** Null while the provider is unknown. */
  const cost = computed(() => imageCredits(costOf("map_style_generation", { size: STYLE_CHARGE_SIZE })));
  /** Something would be lost, or is on its way: the leave guard asks. */
  const pending = computed(() => phase.value !== "idle");

  let disposed = false;

  function showDrawn(picture: Blob | null) {
    if (drawnUrl.value) URL.revokeObjectURL(drawnUrl.value);
    drawnUrl.value = picture ? URL.createObjectURL(picture) : null;
  }

  function drop() {
    for (const take of takes.value) URL.revokeObjectURL(take.url);
    takes.value = [];
    chosen.value = 0;
    stranded.value = false;
    showDrawn(null);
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
  async function paint(look: MapPaintLookId, suffix: string, smallNames: boolean): Promise<void> {
    phase.value = "painting";
    error.value = null;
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

      const plates = await renderPlates(plateInputs(place, recipe, view), smallNames);
      // Drawn before anything is paid for, so a drawing that fails costs nothing.
      const drawn = await renderDrawn(plateInputs(place, recipe, view));
      const input = await fitPaintInput(plates.bare, provider);
      const image_b64 = await blobToBase64(input.png);
      // A DM who left while the plates were drawn is not charged for a picture nobody will see.
      // Read the row last, right before the credits go: a painting that could not be saved is not made.
      const changed = changedSince(place, await readRow(place.id));
      if (changed) throw new PlaceChanged(`${changed} Open the map again before painting. Nothing was charged.`);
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
      const laid = await layBack(raw.picture, plates.lettering, plates.light, input.crop, input.sent);
      const picture = await encodeMarked(laid.canvas, raw.mark);
      if (disposed) return;
      const take = {
        url: URL.createObjectURL(picture),
        drifted: laid.drifted,
        saved: false,
        place,
        look,
        picture,
        printed: plates.printed,
        left: plates.left,
        plan: planKey(recipe, letteringOf(place)),
        view,
      };
      showDrawn(drawn.png);
      takes.value = [...takes.value, take];
      chosen.value = takes.value.length - 1;
    } catch (e) {
      error.value = message(e);
    } finally {
      stopAiQuotes();
      phase.value = takes.value.length ? "checking" : "idle";
    }
  }

  /** The first painting, or another beside the ones held, at the same price. */
  function start(look: MapPaintLookId, suffix: string, smallNames: boolean): Promise<void> {
    if (phase.value === "painting" || phase.value === "saving") return Promise.resolve();
    return paint(look, suffix, smallNames);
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
  async function replacePicture(
    id: string,
    url: string,
    blocker: (row: FreshRow) => string | null,
    recipeFor: (held: MapRecipe, view: View) => MapRecipe,
  ) {
    let written = false;
    try {
      for (let attempt = 0; attempt < 2 && !written; attempt++) {
        const row = await readRow(id);
        // An earlier try whose reply was lost: the same bytes have the same address, so it is already in place.
        if (row.map_url === url) {
          written = true;
          break;
        }
        const difference = blocker(row);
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
    await deleteLocalMap(id).catch((err: unknown) => reportHandledError(err, "mapwright:forget-local-map"));
    void queryClient.invalidateQueries({ queryKey: [LOCATIONS_QUERY_KEY] });
  }

  /** True once the painting is on the place. False leaves it here to be accepted again. */
  async function accept(): Promise<boolean> {
    const take = held.value;
    if (phase.value !== "checking" || !take) return false;
    phase.value = "saving";
    error.value = null;
    try {
      const user = getCurrentUser();
      if (!user) throw new Error("Not authenticated");
      // Not through `useImageUpload`: it encodes again, and the painting is already the file to keep.
      const url = await uploadWithVariants({ bucket: "locationImages", userId: user.id, blob: take.picture });
      if (!url) throw new Error("The painting could not be uploaded.");
      await replacePicture(
        take.place.id,
        url,
        (row) => whyNotOn(take, row),
        (recipe) => ({ ...recipe, printed: take.printed, painted: { plan: take.plan, look: take.look, ...(take.left.length > 0 && { left: take.left }) } }),
      );
      void logImageGeneration({
        kind: "map",
        imageUrl: url,
        prompt: `${take.place.name}, ${take.look} painting`,
        targetId: take.place.id,
        targetColumn: "map_url",
        campaignId: take.place.campaign_id ?? undefined,
      });
      drop();
      phase.value = "idle";
      return true;
    } catch (e) {
      stranded.value = e instanceof PlaceChanged;
      error.value = stranded.value ? `${message(e)} The painting cannot go on the map now. Save it as a file to keep it.` : message(e);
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
      await replacePicture(
        place.id,
        url,
        (row) => changedSince(place, row),
        ({ painted: _painted, ...unpainted }) => ({ ...unpainted, printed: drawn.printed }),
      );
      return true;
    } catch (e) {
      error.value = message(e);
      return false;
    } finally {
      phase.value = "idle";
    }
  }

  /** The painting on show to the DM's device, with its AI mark. */
  function saveFile() {
    const take = held.value;
    if (!take) return;
    downloadBlob(take.picture, `${take.place.name} painting.webp`);
    takes.value = takes.value.map((other) => (other === take ? { ...other, saved: true } : other));
  }

  return { phase, pending, takeLooks, chosen, resultUrl, drawnUrl, drifted, stranded, saved, cost, error, start, accept, discard, backToDrawn, saveFile };
}
