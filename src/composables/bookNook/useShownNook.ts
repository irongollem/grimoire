import { computed, type ComputedRef, type MaybeRefOrGetter, toValue } from "vue";
import { useHideAiArt } from "@/composables/ai/useHideAiArt";
import { layersOf, type Scene } from "@/lib/bookNook/scene";
import type { BookNook } from "@/types/bookNook.types";

/** Every picture a scene is drawn from: each layer's image, the one a moment turns it into, and the frame's two shapes. */
export function scenePictures(scene: Scene): string[] {
  const layers = layersOf(scene);
  const become = layers.map((l) => (l.moment?.change.kind === "become" ? l.moment.change.src : null));
  return [...layers.map((l) => l.src), ...become, scene.frame?.tall, scene.frame?.wide].filter(
    (src): src is string => !!src,
  );
}

/**
 * The nook as this viewer may see it (#1178): null, so the place shows what a place without a nook shows, when
 * Hide AI art is on and any one of its pictures is AI-made or still being checked. A nook is one painting cut
 * into layers; a single AI layer is an AI painting, and showing the rest would be a different picture.
 */
export function useShownNook(nook: MaybeRefOrGetter<BookNook | null | undefined>): ComputedRef<BookNook | null> {
  const { artState } = useHideAiArt();
  return computed(() => {
    const n = toValue(nook);
    if (!n) return null;
    // Every picture is asked before the verdict, so the lookups go out together (the registry batches them).
    const states = [n.still_url, ...scenePictures(n.scene)].map((src) => artState(src));
    return states.every((s) => s === "show") ? n : null;
  });
}
