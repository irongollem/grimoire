/*
 * Scriptorium content: a valid empty chapter body, and normalizing content
 * that arrives from outside this app's own save path (#915 story 2).
 *
 * A chapter's body is a Tiptap document object (`scriptorium_chapters.content`,
 * #1115), so reading stored content needs no parsing and the old string
 * `parseStoredContent` is gone with the column it served.
 *
 * `normalizeImportedDocument` is the import boundary: World Bundle import
 * (`useWorldBundle.ts`) is the one place content can arrive from outside this
 * app's own editor. A bundle exported long ago can still carry a raw HTML
 * string, a JSON string or a pre-v3 JSON shape. It folds what the old
 * lazy-migrate-on-open passes did (`<hr>`/`horizontalRule` becomes `pageBreak`;
 * decoration nodes and absolute images are lifted into `page_furniture`) into
 * ONE conversion at the edge. Lifted furniture anchors to page 1 of the chapter
 * the content becomes, so the caller passes that chapter's id.
 *
 * `htmlToScriptoriumJson` is exported standalone (pure, no I/O).
 */

import { generateJSON, type JSONContent } from "@tiptap/core";
import { createScriptoriumExtensions } from "@/scriptorium/lib/scriptoriumExtensions";
import { createFurnitureItem, parsePageFurniture } from "@/scriptorium/lib/furniture/model";
import { EDITOR_PAGE_DIMENSIONS_PX } from "@/scriptorium/public/lib/editorConstants";
import type { PageFurnitureItem, FurnitureAnchor } from "@/scriptorium/public/types";

/** A valid, empty Tiptap document. */
export function emptyDoc(): JSONContent {
  return { type: "doc", content: [] };
}

// ── Import-boundary normalization ───────────────────────────────────────────

/** The three decoration node types retired from the schema (#915 story 2) —
 *  new decorations are page furniture, never content nodes; these three
 *  shapes only ever appear in content this module is normalizing away from. */
const LEGACY_DECORATION_TYPES = new Set(["watercolor", "watermark", "artistCredit"]);

/** Legacy positions were px against an A4 page; convert to % of the page box. */
const PAGE = EDITOR_PAGE_DIMENSIONS_PX.A4;
function pxToPct(value: unknown, axis: "w" | "h"): number {
  const px =
    typeof value === "string" ? parseFloat(value) : typeof value === "number" ? value : 0;
  if (!Number.isFinite(px)) return 0;
  return Math.round((px / PAGE[axis]) * 1000) / 10; // one decimal
}

function isLegacyDecorationNode(node: JSONContent): boolean {
  if (LEGACY_DECORATION_TYPES.has(node.type ?? "")) return true;
  return node.type === "image" && node.attrs?.layoutMode === "absolute";
}

function legacyDecorationToFurniture(node: JSONContent, anchor: FurnitureAnchor): PageFurnitureItem {
  const a = node.attrs ?? {};
  switch (node.type) {
    case "watercolor":
      return createFurnitureItem("watercolor", anchor, {
        x: pxToPct(a.left, "w"),
        y: pxToPct(a.top, "h"),
        width: pxToPct(a.width, "w") || 35,
        z: "under",
        props: { variant: a.variant ?? 1, color: a.color ?? "#7d1c1c", opacity: a.opacity ?? 80 },
      });
    case "watermark":
      return createFurnitureItem("watermark", anchor, {
        z: "under",
        props: { text: a.text ?? "DRAFT", rotation: a.rotation ?? -30, opacity: a.opacity ?? 15 },
      });
    case "artistCredit":
      return createFurnitureItem("artistCredit", anchor, {
        props: { artistName: a.artistName ?? "", position: a.position ?? "bottom-right" },
      });
    default: // absolute image
      return createFurnitureItem("art", anchor, {
        x: pxToPct(a.posLeft, "w"),
        y: pxToPct(a.posTop, "h"),
        width: pxToPct(a.width, "w") || 40,
        z: "over",
        props: { src: a.src ?? "" },
      });
  }
}

export interface NormalizedContent {
  content: JSONContent;
  furniture: PageFurnitureItem[];
}

/**
 * Convert top-level `horizontalRule` nodes to `pageBreak` nodes, and lift
 * top-level legacy decoration / absolute-image nodes into page furniture —
 * what `migrateV1ToV2` + `migrateV2ToV3` did as two lazy-on-open passes,
 * folded into one pass over a JSON document that may predate either. Returns
 * a new doc; the input is not mutated. Non-doc / empty input passes through
 * unchanged with no furniture.
 */
function normalizeJsonDoc(doc: JSONContent, chapterId: string): NormalizedContent {
  if (!doc || doc.type !== "doc" || !Array.isArray(doc.content)) {
    return { content: doc, furniture: [] };
  }
  const kept: JSONContent[] = [];
  const furniture: PageFurnitureItem[] = [];
  let lastBlockId: string | null = null;

  for (const raw of doc.content) {
    const node = raw?.type === "horizontalRule" ? { type: "pageBreak" } : raw;
    if (isLegacyDecorationNode(node)) {
      const anchor: FurnitureAnchor = lastBlockId
        ? { type: "block", blockId: lastBlockId }
        : { type: "page", chapterId, page: 1 };
      furniture.push(legacyDecorationToFurniture(node, anchor));
      continue; // drop from content
    }
    kept.push(node);
    const id = node.attrs?.blockId;
    if (typeof id === "string" && id) lastBlockId = id;
  }

  return { content: { ...doc, content: kept }, furniture };
}

/**
 * Convert a raw HTML document body into current-version Tiptap JSON +
 * furniture. Pure (aside from `DOMParser`, available in every runtime this
 * ships to and in vitest's happy-dom) — exported standalone so the two
 * production rows that still hold raw HTML can be converted directly with
 * this one function, without going through a whole row.
 *
 * Legacy decoration markup (`img[data-type="watercolor"]`,
 * `div[data-type="watermark"]`, `div[data-type="artistCredit"]`) is stripped
 * in a pre-pass, before Tiptap's schema-based HTML parser ever sees it: those
 * three node types are no longer registered (see `scriptoriumExtensions.ts`),
 * so left in place a `div[data-type="watermark"]` would fall through
 * ProseMirror's "unrecognised element → parse its children instead" rule and
 * dump its caption text into the content stream as a stray paragraph.
 * Stripping first means the schema never has to know these shapes existed.
 *
 * There is no `data-block-id` on markup this old, so every decoration found
 * this way anchors to page 1 — the same fallback the block-anchored lift uses
 * when there is no preceding block. An absolute-position image
 * (`img[data-layout-mode="absolute"]`) is lifted in the same pre-pass, through
 * the same mapping as its JSON form: the image node no longer has that mode
 * (#1175, a picture placed on the page is art furniture), so the schema would
 * otherwise read it as an ordinary inline image.
 */
export function htmlToScriptoriumJson(html: string, chapterId: string): NormalizedContent {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const furniture: PageFurnitureItem[] = [];
  const anchor: FurnitureAnchor = { type: "page", chapterId, page: 1 };

  doc.body
    .querySelectorAll(
      'img[data-type="watercolor"], div[data-type="watermark"], div[data-type="artistCredit"]',
    )
    .forEach((el) => {
      const type = el.getAttribute("data-type");
      if (type === "watercolor") {
        furniture.push(
          createFurnitureItem("watercolor", anchor, {
            x: pxToPct(el.getAttribute("data-left"), "w"),
            y: pxToPct(el.getAttribute("data-top"), "h"),
            width: pxToPct(el.getAttribute("data-width"), "w") || 35,
            z: "under",
            props: {
              variant: Number(el.getAttribute("data-variant")) || 1,
              color: el.getAttribute("data-color") ?? "#7d1c1c",
              opacity: Number(el.getAttribute("data-opacity")) || 80,
            },
          }),
        );
      } else if (type === "watermark") {
        furniture.push(
          createFurnitureItem("watermark", anchor, {
            z: "under",
            props: {
              text: el.getAttribute("data-text") ?? "DRAFT",
              rotation: Number(el.getAttribute("data-rotation")) || -30,
              opacity: Number(el.getAttribute("data-opacity")) || 15,
            },
          }),
        );
      } else if (type === "artistCredit") {
        furniture.push(
          createFurnitureItem("artistCredit", anchor, {
            props: {
              artistName: el.getAttribute("data-artist-name") ?? "",
              position: el.getAttribute("data-position") ?? "bottom-right",
            },
          }),
        );
      }
      el.remove();
    });

  doc.body.querySelectorAll('img[data-layout-mode="absolute"]').forEach((img) => {
    const legacy: JSONContent = {
      type: "image",
      attrs: {
        src: img.getAttribute("src"),
        width: img.getAttribute("width"),
        posTop: img.getAttribute("data-pos-top"),
        posLeft: img.getAttribute("data-pos-left"),
      },
    };
    furniture.push(legacyDecorationToFurniture(legacy, anchor));
    (img.closest(".sc-img-wrap") ?? img).remove();
  });

  const json = generateJSON(doc.body.innerHTML, createScriptoriumExtensions()) as JSONContent;
  const lifted = normalizeJsonDoc(json, chapterId);
  return { content: lifted.content, furniture: [...furniture, ...lifted.furniture] };
}

/**
 * Normalize one imported chapter body to current-version `{ content,
 * page_furniture }`. `content` may be a Tiptap object, a JSON string of one, a
 * raw HTML string (a bundle exported before JSON bodies) or absent; an absent
 * or blank body becomes an empty document. Existing `page_furniture` on the row
 * is preserved and merged with anything this pass lifts.
 */
export function normalizeImportedDocument(
  row: { content?: unknown; page_furniture?: unknown },
  chapterId: string,
): { content: JSONContent; page_furniture: PageFurnitureItem[] } {
  const raw = row.content;
  const existingFurniture = parsePageFurniture(row.page_furniture);

  if (isTiptapDoc(raw)) {
    const normalized = normalizeJsonDoc(raw, chapterId);
    return { content: normalized.content, page_furniture: [...existingFurniture, ...normalized.furniture] };
  }
  if (typeof raw !== "string" || !raw.trim()) {
    return { content: emptyDoc(), page_furniture: existingFurniture };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch {
    parsedJson = null;
  }
  const normalized = isTiptapDoc(parsedJson)
    ? normalizeJsonDoc(parsedJson, chapterId)
    : htmlToScriptoriumJson(raw, chapterId);

  return {
    content: normalized.content,
    page_furniture: [...existingFurniture, ...normalized.furniture],
  };
}

function isTiptapDoc(value: unknown): value is JSONContent {
  return !!value && typeof value === "object" && (value as JSONContent).type === "doc";
}
