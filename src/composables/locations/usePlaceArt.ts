/**
 * A place's picture, its arms, sign or front door (design 13, frames 12 and 13): what it shows and the ways to set
 * it. One instance belongs to whoever holds the picture (the details card's head, or the writing card), and the
 * square, the opened picture and the Change / Upload / Generate row all act through it, so a running upload or
 * generation survives the dialog closing.
 *
 * Where a new picture goes is the owner's `save`, called with the id of the place the action was started on: the
 * DM may have moved to another place before the picture arrived.
 */
import { computed, onBeforeUnmount, ref } from "vue";
import { useEntityImageGeneration } from "@/ai/useEntityImageGeneration";
import { buildEntityContext, toPlainText } from "@/ai/utils";
import { useAiCredits } from "@/composables/ai/useAiCredits";
import { useCampaignProviders } from "@/composables/ai/useCampaignProviders";
import { useHideAiArt } from "@/composables/ai/useHideAiArt";
import { useOutOfCredits } from "@/composables/ai/useOutOfCredits";
import { useNookForPlace } from "@/composables/bookNook/useShowNookAtPlace";
import { useShownNook } from "@/composables/bookNook/useShownNook";
import { useStartNook } from "@/composables/bookNook/useStartNook";
import { useImageUpload } from "@/composables/useImageUpload";
import { useLowArt } from "@/composables/useLowArt";
import { isImageFile, pasteKeyLabel } from "@/composables/usePasteFiles";
import { useToast } from "@/composables/useToast";
import { canIlluminate } from "@/illuminator/public/lib/canIlluminate";
import { reportHandledError } from "@/lib/observability/sentry";
import { releaseStoredUrls } from "@/lib/storage";
import { useCampaignStore } from "@/stores/campaign";
import { LOCATION_TYPE_LABELS, STORE_LOCATION_TYPES } from "@/types/location.types";
import type { Location, LocationType } from "@/types/location.types";

/** The opened picture's title: a town's arms, a shop's sign, a building's front door (frame 13). */
export function pictureTitle(name: string, type: LocationType): string {
  if (type === "city" || type === "town" || type === "village") return `The arms of ${name}`;
  if (STORE_LOCATION_TYPES.has(type)) return `The sign of ${name}`;
  if (type === "building") return `The front door of ${name}`;
  return name;
}

export interface PlaceArtSource {
  /** The saved place, or null while it is being created. */
  location: () => Location | null;
  /** The picture as this surface holds it: the row's, or an editor's draft of it. */
  imageUrl: () => string | null;
  name: () => string;
  type: () => LocationType;
  description: () => string | null;
  save: (placeId: string | null, url: string | null) => void;
}

export function usePlaceArt(source: PlaceArtSource) {
  const location = computed(source.location);
  const imageUrl = computed(source.imageUrl);
  const name = computed(() => source.name() || "Unnamed place");
  const title = computed(() => pictureTitle(name.value, source.type()));

  const { lowArt } = useLowArt();
  // Hide AI art (#1178): an AI-made picture is drawn as if the place had none.
  const { shownArt } = useHideAiArt();
  const { data: heldNook } = useNookForPlace(location);
  const nookId = computed(() => location.value?.book_nook_id ?? null);
  const nook = useShownNook(() => (nookId.value ? (heldNook.value ?? null) : null));
  const still = computed(() => shownArt(nook.value?.still_url ?? imageUrl.value));
  /** There is a picture, whether or not this viewer draws it: "Add picture" is only for a place with none. */
  const hasPicture = computed(() => !!imageUrl.value || !!nookId.value);
  /**
   * A place with a Book Nook shows the nook, never `image_url`, so a picture chosen, uploaded, dropped or painted
   * for it would replace a stored picture nothing on screen shows. The nook is changed in its studio.
   */
  const replaceable = computed(() => !nookId.value);

  // Every file uploaded here. One replaced before anything saved is named by no row; the server keeps those a
  // saved row names and queues the rest behind its grace period (#1422).
  const uploads = new Set<string>();
  onBeforeUnmount(() => {
    releaseStoredUrls([...uploads]).catch((err: unknown) => reportHandledError(err, "placeArt:release-unsaved"));
  });

  const toast = useToast();
  const { isUploading, uploadError, upload: store } = useImageUpload("location-images");

  async function upload(file: File): Promise<string | null> {
    if (!replaceable.value) return null;
    const id = location.value?.id ?? null;
    const url = await store(file);
    if (!url) return null;
    uploads.add(url);
    source.save(id, url);
    return url;
  }

  /** A drop from the desktop, or a picture dragged out of another tab (which arrives as an address, not a file). */
  async function drop(data: DataTransfer | null): Promise<void> {
    const file = data?.files[0];
    if (file && isImageFile(file)) {
      await upload(file);
      return;
    }
    const address = data
      ?.getData("text/uri-list")
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line && !line.startsWith("#"));
    if (!address) return;
    try {
      const response = await fetch(address);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      if (!blob.type.startsWith("image/")) throw new Error("Not an image");
      await upload(new File([blob], "picture", { type: blob.type }));
    } catch {
      toast.error("Can't fetch this picture directly. Save it to disk first, then drag the file.");
    }
  }

  async function pasteFromClipboard(): Promise<void> {
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith("image/"));
        if (!type) continue;
        await upload(new File([await item.getType(type)], "pasted", { type }));
        return;
      }
      toast.info("No picture on the clipboard.");
    } catch {
      toast.error(`Could not read the clipboard. Point at the picture and press ${pasteKeyLabel()}.`);
    }
  }

  // ── AI generation ────────────────────────────────────────────────────────
  const campaign = useCampaignStore();
  const { isGenerating, error: generateError, generate: paint } = useEntityImageGeneration("location-images");
  const { costOf } = useAiCredits();
  const { requireCredits } = useOutOfCredits();
  const { imageCredits } = useCampaignProviders();
  const context = computed(() =>
    buildEntityContext([source.name(), LOCATION_TYPE_LABELS[source.type()], toPlainText(source.description())]),
  );
  const cost = computed(() => imageCredits(costOf("entity_image", { size: "1024x1536" })));
  const canGenerate = computed(() => campaign.canGenerate && !!context.value.trim());

  async function generate(): Promise<void> {
    const id = location.value?.id ?? null;
    if (!(await requireCredits(cost.value))) return;
    const url = await paint({ kind: "location", context: context.value, targetId: id });
    if (url) source.save(id, url);
  }

  // ── Book Nook ────────────────────────────────────────────────────────────
  const { starting, startFromPicture } = useStartNook();
  /** A new place has no row to show a nook at, and a place shows one nook. */
  const canStartNook = computed(() => !!location.value && !nookId.value);

  async function bringToLife(picture: string | null = imageUrl.value): Promise<void> {
    const place = location.value;
    if (!place || !picture) return;
    await startFromPicture({ id: place.id, name: name.value, image_url: picture });
  }

  // ── The pickers the square hosts ─────────────────────────────────────────
  const fileInput = ref<HTMLInputElement | null>(null);
  let nookAfterUpload = false;
  function chooseFile(): void {
    nookAfterUpload = false;
    fileInput.value?.click();
  }
  /** "Make a Book Nook" from the add menu: a nook is painted from a picture, so one without any asks for it first. */
  async function makeNook(): Promise<void> {
    if (imageUrl.value) {
      await bringToLife();
      return;
    }
    nookAfterUpload = true;
    fileInput.value?.click();
  }
  async function fileChosen(file: File): Promise<void> {
    const startNook = nookAfterUpload;
    nookAfterUpload = false;
    const url = await upload(file);
    if (url && startNook) await bringToLife(url);
  }

  const libraryOpen = ref(false);
  const refineOpen = ref(false);
  const illuminating = ref(false);
  const illuminable = computed(() => (imageUrl.value && canIlluminate(imageUrl.value) ? imageUrl.value : null));

  return {
    location,
    imageUrl,
    name,
    title,
    lowArt,
    shownArt,
    nook,
    nookId,
    still,
    hasPicture,
    replaceable,
    upload,
    drop,
    pasteFromClipboard,
    isUploading,
    uploadError,
    canGenerate,
    cost,
    isGenerating,
    generateError,
    generate,
    starting,
    canStartNook,
    bringToLife,
    fileInput,
    chooseFile,
    makeNook,
    fileChosen,
    libraryOpen,
    refineOpen,
    illuminating,
    illuminable,
    /** A picture picked in the library, repainted or illuminated. */
    replace: (url: string | null) => source.save(location.value?.id ?? null, url),
  };
}

export type PlaceArt = ReturnType<typeof usePlaceArt>;
