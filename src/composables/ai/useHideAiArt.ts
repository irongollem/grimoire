import { computed, shallowReactive, type ComputedRef } from "vue";
import { useStorage, type RemovableRef } from "@vueuse/core";
import { safeLocalStorage } from "@/lib/safeLocalStorage";
import { imageProvenanceKey, loadImageProvenance, type ImageProvenanceKey } from "@/lib/storage";
import { reportHandledError } from "@/lib/observability/sentry";

/*
  Hide AI art (#1178): this viewer's switch that stops any picture we know is
  AI-made being painted on their screen. It is the opposite of switching the AI
  label off (`useAiLabelPrefs`): some people do not want to look at AI art
  whatever it is labelled. A hidden picture falls back to whatever its surface
  shows for a record with no picture. Nothing changes in storage, for the DM who
  generated the art, or for anyone else at the table.

  "AI-made" is the image's own record in the provenance registry (#935), found
  by URL, so every size variant of one image answers alike. Any record counts,
  `edited` or not: a picture a person touched up after generating it is still
  AI-made. A URL outside the registered buckets (a bundled asset, a `blob:`
  preview) has no record and is never hidden; stock placeholders are out of
  scope on purpose.

  Fail closed: with the switch on, a stored picture is not painted until its
  answer is in. A flash of the art before it disappears is exactly what this
  viewer asked not to see. A failed lookup also leaves it hidden, and is
  reported. With the switch off nothing is asked and nothing waits.

  The answers live in one reactive map shared by every caller, so a list card,
  a canvas render loop and a CSS background can all ask `artState(url)` inside
  a computed and repaint when the answer lands. The lookups go through
  `loadImageProvenance`, which batches every ask made in one tick into a call
  per 100 images and is the same read `AiImageBadge` makes, so a picture with
  both its chip and this gate still costs one request.

  A viewer's own choice, kept per device like the switches beside it in
  `PicturesSetting` (low art, AI labels).
*/
const HIDE_AI_ART_KEY = "grimoire_hide_ai_art";

// Made on the first call, never while the module evaluates (see useLowArt for the CI failure that taught this).
let stored: RemovableRef<boolean> | null = null;
function hideAiArtStore(): RemovableRef<boolean> {
  stored ??= useStorage<boolean>(HIDE_AI_ART_KEY, false, safeLocalStorage(), {
    serializer: { read: (raw) => raw === "true", write: String },
  });
  return stored;
}

/** Whether a picture may be painted for this viewer. `wait`: the switch is on and its answer is not in yet. */
export type AiArtState = "show" | "hide" | "wait";

/** Image id (bucket + stem) to "is AI-made". Absent: not answered yet. Session-long: a record never changes for its key. */
const answers = shallowReactive(new Map<string, boolean>());
const asking = new Set<string>();

function ask(id: string, key: ImageProvenanceKey): void {
  if (asking.has(id)) return;
  asking.add(id);
  loadImageProvenance(key).then(
    (record) => {
      answers.set(id, record !== null);
      asking.delete(id);
    },
    (error: unknown) => {
      // Stays unanswered, so the picture stays hidden; the next caller to ask tries again.
      asking.delete(id);
      reportHandledError(error, "hideAiArt.lookup", { bucket: key.bucket, stem: key.stem });
    },
  );
}

/**
 * This viewer's Hide AI art switch: `hideAiArt` (read-only), `setHideAiArt`
 * (the one way to change it), `artState(url)`, the gate every surface that
 * paints a stored picture asks, and `shownArt(url)`, the same answer as a URL
 * or null for the surfaces that paint without `FocalImage`. Safe to call inside a computed or a render
 * loop: it starts the lookup for an unanswered image and is reactive to the
 * answer, so whatever read it repaints when the answer lands.
 */
export function useHideAiArt(): {
  hideAiArt: ComputedRef<boolean>;
  setHideAiArt: (enabled: boolean) => void;
  artState: (url: string | null | undefined) => AiArtState;
  shownArt: (url: string | null | undefined) => string | null;
} {
  const store = hideAiArtStore();
  const hideAiArt = computed(() => store.value);

  /** Hides or shows AI-made pictures on this device and remembers the choice. */
  function setHideAiArt(enabled: boolean) {
    store.value = enabled;
  }

  function artState(url: string | null | undefined): AiArtState {
    if (!store.value || !url) return "show";
    const key = imageProvenanceKey(url);
    if (!key) return "show";
    const id = `${key.bucket}\u0000${key.stem}`;
    const isAi = answers.get(id);
    if (isAi === undefined) {
      ask(id, key);
      return "wait";
    }
    return isAi ? "hide" : "show";
  }

  /**
   * The URL to paint, or null while it is hidden or still being checked. The
   * one form a raw `<img>`, an SVG `<image>`, a CSS background or a canvas loader
   * uses: treat null exactly as "this record has no picture".
   */
  function shownArt(url: string | null | undefined): string | null {
    return url && artState(url) === "show" ? url : null;
  }

  return { hideAiArt, setHideAiArt, artState, shownArt };
}

/** Test seam: forget every answer, so a test's registry mock is asked afresh. */
export function forgetAiArtAnswers(): void {
  answers.clear();
  asking.clear();
}
