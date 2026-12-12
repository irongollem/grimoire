/*
 * The node types that are a picture: the editor's own image, and the picture of
 * a detached entry (a linked monster turned into text). Both carry the picture
 * recipe (original, illuminate, bakedFor), so every place that selects, bakes,
 * lists or reads a picture asks here instead of naming "image", or an entry's
 * picture would be a bare file the panel and the Illuminator cannot reach.
 */
export const PICTURE_NODE_TYPES = ["image", "entryArt"] as const;

export function isPictureNode(name: string | null | undefined): boolean {
  return PICTURE_NODE_TYPES.some((n) => n === name);
}

/** The entry's picture: its CSS grid lays it out, so it has no layer, size, align or wrap of its own. */
export function isEntryArt(name: string | null | undefined): boolean {
  return name === "entryArt";
}
