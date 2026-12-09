/*
 * Hide AI art (#1178) for pictures drawn inside HTML the app does not render
 * picture by picture: a Tiptap editor's document (a note, a Scriptorium
 * chapter), the read-only handout and chapter views, the book as spreads.
 * They have no one component to gate, but they all end as `<img>` elements
 * under one root.
 *
 * A picture the viewer must not see, or whose answer is still out (fail
 * closed), is hidden by a stylesheet scoped to that root, never by writing on
 * the `<img>` itself: inside an editor, ProseMirror watches its own DOM and
 * treats a style written onto a node as an edit to read back, which would
 * undo the hide or fight it. Only the root carries a mark (ProseMirror ignores
 * attribute changes on its root). A picture is judged by its recipe's
 * untouched file (`data-original`) as well as its `src`, since a baked or
 * previewed copy of an AI picture is still one; `wrapper` names the block a
 * wrapped picture sits in, which goes with it.
 *
 * Only the screen changes: the document, the print layout and every export
 * keep the picture, because a file someone downloads is for other people. The
 * hide follows the pictures under the root as they change and each answer as
 * it lands.
 */
import { onScopeDispose, ref, watchEffect } from "vue";
import { useHideAiArt } from "@/composables/ai/useHideAiArt";

const SCOPE_ATTR = "data-ai-art-scope";
let scopes = 0;

/** A URL as a quoted CSS attribute value. */
function cssString(value: string): string {
  return `"${value.replace(/["\\]/g, "\\$&").replace(/\n/g, "\\a ")}"`;
}

export function useHideAiPictures(root: () => Element | null | undefined, { wrapper }: { wrapper?: string } = {}): void {
  const { shownArt } = useHideAiArt();
  const scope = `s${++scopes}`;
  // Bumped when the pictures under the root change, so their answers are read again.
  const changed = ref(0);
  let style: HTMLStyleElement | null = null;

  watchEffect((onCleanup) => {
    const el = root();
    if (!el) return;
    el.setAttribute(SCOPE_ATTR, scope);
    const observer =
      typeof MutationObserver === "undefined"
        ? null
        : new MutationObserver(() => {
            changed.value += 1;
          });
    observer?.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ["src", "data-original"] });
    onCleanup(() => {
      observer?.disconnect();
      el.removeAttribute(SCOPE_ATTR);
    });
    // In step with the stylesheet below, or a new root is unmarked for a tick and its pictures paint.
  }, { flush: "sync" });

  watchEffect(
    () => {
      void changed.value;
      const el = root();
      const hidden = new Set<string>();
      for (const img of el?.querySelectorAll("img") ?? []) {
        for (const url of [img.getAttribute("data-original"), img.getAttribute("src")]) {
          if (url && shownArt(url) === null) hidden.add(url);
        }
      }
      const pictures = [...hidden].flatMap((url) => [`img[src=${cssString(url)}]`, `img[data-original=${cssString(url)}]`]);
      const at = `[${SCOPE_ATTR}="${scope}"]`;
      const selectors = pictures.flatMap((pic) => [`${at} ${pic}`, ...(wrapper ? [`${at} ${wrapper}:has(${pic})`] : [])]);
      const css = selectors.length ? `${selectors.join(",\n")} { display: none !important; }` : "";
      if (!css) {
        style?.remove();
        style = null;
        return;
      }
      if (!style) {
        style = document.createElement("style");
        style.setAttribute("data-hide-ai-art", scope);
        document.head.append(style);
      }
      if (style.textContent !== css) style.textContent = css;
    },
    // Pre-paint, not post: a picture appears in the DOM and is hidden in the same task.
    { flush: "sync" },
  );

  onScopeDispose(() => {
    style?.remove();
    style = null;
  });
}
