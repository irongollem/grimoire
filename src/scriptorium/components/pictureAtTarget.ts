import type { Editor } from "@tiptap/core";
import { isPictureNode } from "@/scriptorium/tiptap/pictureNodes";

/**
 * The position of the picture node a double-click landed on, or null when it landed on anything else.
 * Found by walking the document and asking each picture's DOM whether it holds the target, because the
 * image node draws a wrapper and the click lands on the img inside it.
 */
export function pictureNodeAt(editor: Editor, target: EventTarget | null): number | null {
  if (!(target instanceof Node) || editor.isDestroyed) return null;
  if (!editor.view.dom.contains(target)) return null;
  let found: number | null = null;
  editor.state.doc.descendants((node, pos) => {
    if (found !== null) return false;
    if (!isPictureNode(node.type.name)) return true;
    const dom = editor.view.nodeDOM(pos);
    if (dom && dom.contains(target)) found = pos;
    return false;
  });
  return found;
}
